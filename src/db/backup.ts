import { db, type Answer, type Day, type Deck, type Folder, type Picture, type Progress, type Sentence, type SettingRow, type Word } from './schema.ts'
import { saveSetting } from './settings.ts'

/** Номер вида копии. При изменении структуры увеличивается, старые копии должны читаться. */
const FORMAT = 3

export interface Backup {
  app: 'miftah'
  format: number
  createdAt: number
  folders: Folder[]
  decks: Deck[]
  words: Word[]
  progress: Progress[]
  answers: Answer[]
  days: Day[]
  sentences: Sentence[]
  pictures: (Omit<Picture, 'data'> & { data: string })[]
  settings: SettingRow[]
}

const live = <T extends { deleted: 0 | 1 }>(list: T[]) => list.filter((x) => x.deleted === 0)

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

function fromBase64(text: string): ArrayBuffer {
  const s = atob(text)
  const bytes = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i)
  return bytes.buffer
}

export async function makeBackup(): Promise<Backup> {
  return db.transaction('r', db.tables, async () => ({
    app: 'miftah' as const,
    format: FORMAT,
    createdAt: Date.now(),
    folders: live(await db.folders.toArray()),
    decks: live(await db.decks.toArray()),
    words: live(await db.words.toArray()),
    progress: live(await db.progress.toArray()),
    answers: live(await db.answers.toArray()),
    days: live(await db.days.toArray()),
    sentences: live(await db.sentences.toArray()),
    pictures: live(await db.pictures.toArray()).map((p) => ({ ...p, data: toBase64(p.data) })),
    settings: await db.settings.toArray(),
  }))
}

/** Проверяет файл до того, как что-то менять. Бросает ошибку с понятным текстом. */
export function readBackup(text: string): Backup {
  let b: Backup
  try {
    b = JSON.parse(text)
  } catch {
    throw new Error('Это не копия Мифтаха: файл не читается.')
  }
  if (!b || b.app !== 'miftah') throw new Error('Это не копия Мифтаха.')
  if (typeof b.format !== 'number' || b.format > FORMAT) {
    throw new Error('Копия сделана в более новой версии приложения. Сначала обновите приложение.')
  }
  // Копии с этапа 1: журнала ответов ещё не было
  if (b.format === 1 && Array.isArray(b.decks) && Array.isArray(b.progress)) {
    b.decks = b.decks.map((d) => ({ ...d, reviewed: [], tested: 0 }))
    b.progress = b.progress.map((p) => ({ ...p, known: 0 }))
    b.answers = []
    b.days = []
  }
  // До этапа 3 своих предложений не было
  if (b.format < 3) b.sentences = []
  const lists = [b.answers, b.days, b.sentences, b.folders, b.decks, b.words, b.progress, b.pictures, b.settings]
  if (!lists.every(Array.isArray)) throw new Error('Копия повреждена: в ней не хватает данных.')
  const decks = new Set(b.decks.map((d) => d.id))
  const good =
    b.words.every((w) => typeof w.id === 'string' && typeof w.ar === 'string' && typeof w.ru === 'string' && decks.has(w.deckId)) &&
    b.decks.every((d) => typeof d.id === 'string' && typeof d.name === 'string') &&
    b.folders.every((f) => typeof f.id === 'string' && typeof f.name === 'string') &&
    b.pictures.every((p) => typeof p.id === 'string' && typeof p.data === 'string')
  if (!good) throw new Error('Копия повреждена: часть слов не читается.')
  return b
}

/** Заменяет всё содержимое копией. Всё или ничего. */
export async function restoreBackup(b: Backup): Promise<void> {
  const pictures: Picture[] = b.pictures.map((p) => ({ ...p, data: fromBase64(p.data) }))
  await db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) await table.clear()
    await db.folders.bulkAdd(b.folders)
    await db.decks.bulkAdd(b.decks)
    await db.words.bulkAdd(b.words)
    await db.progress.bulkAdd(b.progress)
    await db.answers.bulkAdd(b.answers)
    await db.days.bulkAdd(b.days)
    await db.sentences.bulkAdd(b.sentences)
    await db.pictures.bulkAdd(pictures)
    await db.settings.bulkAdd(b.settings)
    await saveSetting('seeded', true)
    await saveSetting('welcomed', true)
  })
}
