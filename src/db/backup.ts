import { db, type Answer, type Day, type Deck, type Folder, type Picture, type Progress, type Sentence, type SettingRow, type Word } from './schema.ts'
import { saveSetting } from './settings.ts'

type Synced = { id: string; updatedAt: number; deleted: 0 | 1; life?: number }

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
  const tables = db.tables.filter((t) => t.name !== 'outbox' && t.name !== 'sync')
  return db.transaction('r', tables, async () => ({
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

/**
 * Заменяет всё содержимое копией. Всё или ничего.
 * Записи получают новую «жизнь» (life): на сервере и на других телефонах копия победит всё, что было раньше.
 * Лишнее не стирается, а отмечается удалённым, иначе сервер прислал бы его обратно.
 */
export async function restoreBackup(b: Backup): Promise<void> {
  const life = Date.now()
  const pictures: Picture[] = b.pictures.map((p) => ({ ...p, data: fromBase64(p.data) }))
  const kinds = { folders: b.folders, decks: b.decks, words: b.words, progress: b.progress, answers: b.answers, sentences: b.sentences, days: b.days, pictures }
  const tables = Object.keys(kinds).map((k) => db.table(k))
  await db.transaction('rw', [...tables, db.runs, db.settings], async () => {
    await db.runs.clear()
    for (const [kind, rows] of Object.entries(kinds)) {
      // День и картинку можно поставить заново и без новой жизни, см. rules/merge.ts
      const stamp = { updatedAt: life, ...(kind === 'days' || kind === 'pictures' ? {} : { life }) }
      const table = db.table<Synced>(kind)
      const keep = new Set(rows.map((r) => r.id))
      const gone = (await table.toArray()).filter((r) => !keep.has(r.id) && r.deleted === 0)
      await table.bulkPut(gone.map((r) => ({ ...r, ...(kind === 'pictures' ? { data: new ArrayBuffer(0) } : {}), ...stamp, deleted: 1 as const })))
      await table.bulkPut(rows.map((r) => ({ ...r, ...stamp })))
    }
    await db.settings.clear()
    await db.settings.bulkAdd(b.settings.map(({ key, value }) => ({ key, value, updatedAt: life })))
    await saveSetting('seeded', true)
    await saveSetting('welcomed', true)
  })
}
