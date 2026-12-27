import { cleanText } from '../rules/arabic.ts'
import type { DuplicateChoice, ImportRow } from '../rules/importPlan.ts'
import { bareKey, sameWithHarakat } from '../rules/arabic.ts'
import { today } from '../rules/day.ts'
import { autoPlace } from '../rules/place.ts'
import { splitIntoParts } from '../rules/parts.ts'
import { db, type Deck, type Folder, type Progress, type Word } from './schema.ts'
import { loadSettings, saveSetting } from './settings.ts'
import { TRIAL_DECK_NAME, TRIAL_WORDS } from './trial.ts'

const newId = () => crypto.randomUUID()
const now = () => Date.now()
const alive = <T extends { deleted: 0 | 1 }>(x: T | undefined): x is T => !!x && x.deleted === 0

// ---------- Чтение ----------

export const allFolders = async (): Promise<Folder[]> => (await db.folders.toArray()).filter(alive)
export const allDecks = async (): Promise<Deck[]> => (await db.decks.toArray()).filter(alive)
export const allWords = async (): Promise<Word[]> => (await db.words.toArray()).filter(alive)

export async function deckWords(deckId: string): Promise<Word[]> {
  const list = await db.words.where('deckId').equals(deckId).toArray()
  return list.filter(alive).sort((a, b) => a.order - b.order)
}

export async function progressOf(ids: string[]): Promise<Map<string, Progress>> {
  const rows = await db.progress.bulkGet(ids)
  return new Map(rows.filter(alive).map((p) => [p.id, p]))
}

export async function getAlive(kind: 'word', id: string): Promise<Word | null>
export async function getAlive(kind: 'deck', id: string): Promise<Deck | null>
export async function getAlive(kind: 'folder', id: string): Promise<Folder | null>
export async function getAlive(kind: 'word' | 'deck' | 'folder', id: string) {
  const row = kind === 'word' ? await db.words.get(id) : kind === 'deck' ? await db.decks.get(id) : await db.folders.get(id)
  return alive(row as Word | undefined) ? row : null
}

// ---------- Папки и колоды ----------

export async function createFolder(name: string): Promise<string> {
  const id = newId()
  await db.folders.add({ id, name: cleanText(name), updatedAt: now(), deleted: 0 })
  return id
}

export async function createDeck(name: string, folderId: string | null): Promise<string> {
  const id = newId()
  await db.decks.add({ id, name: cleanText(name), folderId, reviewed: [], tested: 0, updatedAt: now(), deleted: 0 })
  return id
}

export const renameFolder = (id: string, name: string) => db.folders.update(id, { name: cleanText(name), updatedAt: now() })
export const renameDeck = (id: string, name: string) => db.decks.update(id, { name: cleanText(name), updatedAt: now() })
export const moveDeck = (id: string, folderId: string | null) => db.decks.update(id, { folderId, updatedAt: now() })

async function markWordsDeleted(ids: string[]) {
  const t = now()
  await db.words.bulkUpdate(ids.map((key) => ({ key, changes: { deleted: 1 as const, updatedAt: t } })))
  await db.progress.bulkUpdate(ids.map((key) => ({ key, changes: { deleted: 1 as const, updatedAt: t } })))
  const pics = (await db.pictures.bulkGet(ids)).filter(alive).map((p) => p.id)
  await db.pictures.bulkUpdate(pics.map((key) => ({ key, changes: { deleted: 1 as const, data: new ArrayBuffer(0), updatedAt: t } })))
}

const wordTables = [db.words, db.progress, db.pictures] as const

export async function deleteDeck(id: string): Promise<void> {
  await db.transaction('rw', [db.decks, ...wordTables], async () => {
    await markWordsDeleted((await deckWords(id)).map((w) => w.id))
    await db.decks.update(id, { deleted: 1, updatedAt: now() })
  })
}

export async function deleteFolder(id: string, withDecks: boolean): Promise<void> {
  await db.transaction('rw', [db.folders, db.decks, ...wordTables], async () => {
    for (const d of (await allDecks()).filter((d) => d.folderId === id)) {
      if (withDecks) await deleteDeck(d.id)
      else await moveDeck(d.id, null)
    }
    await db.folders.update(id, { deleted: 1, updatedAt: now() })
  })
}

// ---------- Части ----------

/** Заново делит на части только то, что ещё не начато. */
export async function repartition(deckIds: string[], size: number): Promise<void> {
  await db.transaction('rw', [db.words, db.progress], async () => {
    for (const deckId of deckIds) {
      const words = await deckWords(deckId)
      const progress = await progressOf(words.map((w) => w.id))
      const parts = splitIntoParts(
        words.map((w) => {
          const p = progress.get(w.id)
          return { id: w.id, part: p?.part ?? null, started: (p?.startedAt ?? null) !== null }
        }),
        size,
      )
      const changes = [...parts]
        .filter(([id, part]) => progress.get(id)?.part !== part)
        .map(([key, part]) => ({ key, changes: { part, updatedAt: now() } }))
      if (changes.length > 0) await db.progress.bulkUpdate(changes)
    }
  })
}

export async function setNewPerDay(n: number): Promise<void> {
  await db.transaction('rw', [db.settings, db.decks, db.words, db.progress], async () => {
    await saveSetting('newPerDay', n)
    await repartition((await allDecks()).map((d) => d.id), n)
  })
}

// ---------- Слова ----------

export type WordDraft = Pick<
  Word,
  'deckId' | 'ar' | 'ru' | 'type' | 'plural' | 'present' | 'masdar' | 'example' | 'exampleRu' | 'place' | 'starred'
>

/** Убирает лишние пробелы и поля, которые не подходят к типу слова. */
function tidy(d: WordDraft): WordDraft {
  const example = cleanText(d.example)
  return {
    ...d,
    ar: cleanText(d.ar),
    ru: cleanText(d.ru),
    plural: cleanText(d.plural),
    present: cleanText(d.present),
    masdar: cleanText(d.masdar),
    example,
    exampleRu: cleanText(d.exampleRu),
    place: example ? d.place : null,
  }
}

const emptyProgress = (id: string): Progress => ({
  id, part: null, step: 0, due: null, startedAt: null, errors: 0, streak: 0, known: 0, updatedAt: now(), deleted: 0,
})

async function nextOrder(deckId: string): Promise<number> {
  const words = await db.words.where('deckId').equals(deckId).toArray()
  return words.reduce((m, w) => Math.max(m, w.order), 0) + 1
}

export interface NewPicture {
  data: ArrayBuffer
  mime: string
}

export async function addWord(draft: WordDraft, picture?: NewPicture | null): Promise<string> {
  const id = newId()
  await db.transaction('rw', [db.settings, ...wordTables], async () => {
    await db.words.add({
      ...tidy(draft), id, order: await nextOrder(draft.deckId), hasImage: picture ? 1 : 0, paused: 0, updatedAt: now(), deleted: 0,
    })
    await db.progress.add(emptyProgress(id))
    if (picture) await db.pictures.put({ id, ...picture, updatedAt: now(), deleted: 0 })
    await saveSetting('lastDeckId', draft.deckId)
    await repartition([draft.deckId], (await loadSettings()).newPerDay)
  })
  return id
}

/** picture: undefined не трогать, null убрать. Прогресс не сбрасывается. */
export async function updateWord(id: string, draft: WordDraft, picture?: NewPicture | null): Promise<void> {
  await db.transaction('rw', [db.settings, ...wordTables], async () => {
    const old = await db.words.get(id)
    if (!old) return
    const moved = old.deckId !== draft.deckId
    await db.words.update(id, {
      ...tidy(draft),
      ...(moved ? { order: await nextOrder(draft.deckId) } : {}),
      ...(picture === undefined ? {} : { hasImage: picture ? 1 : 0 }),
      updatedAt: now(),
    })
    if (picture) await db.pictures.put({ id, ...picture, updatedAt: now(), deleted: 0 })
    if (picture === null && old.hasImage) {
      await db.pictures.update(id, { data: new ArrayBuffer(0), deleted: 1, updatedAt: now() })
    }
    if (moved) {
      await db.progress.update(id, { part: null, updatedAt: now() })
      await repartition([old.deckId, draft.deckId], (await loadSettings()).newPerDay)
    }
  })
}

export const setStar = (id: string, starred: 0 | 1) => db.words.update(id, { starred, updatedAt: now() })
export const setPlace = (id: string, place: number | null) => db.words.update(id, { place, updatedAt: now() })

/** ⏸ Отложенное слово нигде не появляется. После возврата начатое слово назначается на сегодня. */
export async function setPaused(id: string, paused: 0 | 1): Promise<void> {
  await db.transaction('rw', [db.words, db.progress], async () => {
    await db.words.update(id, { paused, updatedAt: now() })
    const p = await db.progress.get(id)
    if (!paused && p && (p.step > 0 || p.known)) await db.progress.update(id, { due: today(), updatedAt: now() })
  })
}

export async function deleteWord(id: string): Promise<void> {
  await db.transaction('rw', [db.settings, ...wordTables], async () => {
    const w = await db.words.get(id)
    if (!w) return
    await markWordsDeleted([id])
    await repartition([w.deckId], (await loadSettings()).newPerDay)
  })
}

/** Слова, которые совпадают без учёта харакатов. */
export function findTwins(ar: string, words: Word[], exceptId?: string): Word[] {
  const key = bareKey(ar)
  if (!key) return []
  return words.filter((w) => w.id !== exceptId && bareKey(w.ar) === key)
}

// ---------- Пробная колода ----------

/** Создаётся один раз. Если её удалить, сама не возвращается. */
export async function seedTrialDeck(): Promise<void> {
  await db.transaction('rw', [db.settings, db.decks, ...wordTables], async () => {
    const s = await loadSettings()
    if (s.seeded) return
    const deckId = await createDeck(TRIAL_DECK_NAME, null)
    const t = now()
    const words: Word[] = TRIAL_WORDS.map((w, i) => ({
      ...w, id: newId(), deckId, order: i + 1, place: autoPlace(w.example, w), hasImage: 0, starred: 0, paused: 0, updatedAt: t, deleted: 0,
    }))
    await db.words.bulkAdd(words)
    await db.progress.bulkAdd(words.map((w) => emptyProgress(w.id)))
    await repartition([deckId], s.newPerDay)
    await saveSetting('current', { kind: 'deck', id: deckId })
    await saveSetting('firstUseAt', t)
    await saveSetting('seeded', true)
  })
}

/** Пробная колода, в которой ничего не меняли и не начинали. */
async function untouchedTrial(): Promise<{ deck: string; words: Word[] } | null> {
  const same = (w: Word) => TRIAL_WORDS.some((t) => t.ar === w.ar && t.ru === w.ru && t.example === w.example)
  for (const deck of (await allDecks()).filter((d) => d.name === TRIAL_DECK_NAME)) {
    const words = await deckWords(deck.id)
    const progress = await progressOf(words.map((w) => w.id))
    const clean = words.every((w) => same(w) && !w.starred && !w.paused && !w.hasImage && !progress.get(w.id)?.startedAt && !progress.get(w.id)?.known)
    if (words.length === TRIAL_WORDS.length && clean) return { deck: deck.id, words }
  }
  return null
}

/** Сколько слов на телефоне накопил сам человек. Нетронутая пробная колода не считается. */
export async function ownWordsCount(): Promise<number> {
  return (await allWords()).length - ((await untouchedTrial())?.words.length ?? 0)
}

/** У аккаунта пробная колода уже есть с другого телефона: вторая такая же не нужна. */
export async function dropUntouchedTrial(): Promise<void> {
  await db.transaction('rw', [db.settings, db.decks, ...wordTables], async () => {
    const trial = await untouchedTrial()
    if (!trial) return
    const ids = trial.words.map((w) => w.id)
    await db.words.bulkDelete(ids)
    await db.progress.bulkDelete(ids)
    await db.decks.delete(trial.deck)
    const { current } = await loadSettings()
    if (current && 'id' in current && current.id === trial.deck) await db.settings.delete('current')
  })
}

// ---------- Колода по коду ----------

export type SharedWord = Pick<Word, 'ar' | 'ru' | 'type' | 'plural' | 'present' | 'masdar' | 'example' | 'exampleRu' | 'place'> & { image: NewPicture | null }

/** Своя копия чужой колоды: прогресс с нуля. */
export async function addSharedDeck(name: string, list: SharedWord[]): Promise<string> {
  return db.transaction('rw', [db.settings, db.decks, ...wordTables], async () => {
    const deckId = await createDeck(name, null)
    const t = now()
    const words: Word[] = list.map(({ image, ...w }, i) => ({
      ...w, id: newId(), deckId, order: i + 1, hasImage: image ? 1 : 0, starred: 0, paused: 0, updatedAt: t, deleted: 0,
    }))
    await db.words.bulkAdd(words)
    await db.progress.bulkAdd(words.map((w) => emptyProgress(w.id)))
    await db.pictures.bulkAdd(list.flatMap(({ image }, i) => (image ? { id: words[i]!.id, ...image, updatedAt: t, deleted: 0 as const } : [])))
    await repartition([deckId], (await loadSettings()).newPerDay)
    return deckId
  })
}

// ---------- Загрузка из Excel ----------

export interface ImportJob {
  row: ImportRow
  choice: DuplicateChoice
}

export interface ImportResult {
  added: number
  replaced: number
  skipped: number
  /** Слова с примером, где место слова не нашлось. */
  unplaced: string[]
}

/** Всё или ничего: если что-то сорвётся, в приложении останется как было. */
export async function importWords(jobs: ImportJob[], fallbackDeckId: string | null): Promise<ImportResult> {
  const result: ImportResult = { added: 0, replaced: 0, skipped: 0, unplaced: [] }
  await db.transaction('rw', [db.settings, db.folders, db.decks, ...wordTables], async () => {
    const t = now()
    const nameKey = (s: string) => s.toLocaleLowerCase('ru')
    const folders = new Map((await allFolders()).map((f) => [nameKey(f.name), f.id]))
    const decks = new Map((await allDecks()).map((d) => [`${d.folderId ?? ''}|${nameKey(d.name)}`, d.id]))
    const byKey = new Map<string, Word[]>()
    const orders = new Map<string, number>()
    for (const w of await allWords()) {
      const k = bareKey(w.ar)
      byKey.set(k, [...(byKey.get(k) ?? []), w])
      orders.set(w.deckId, Math.max(orders.get(w.deckId) ?? 0, w.order))
    }

    // Папки и колоды создаём заранее. В цикле по словам ждать базу нельзя: на больших файлах Dexie теряет транзакцию
    const deckKey = (row: ImportRow) => `${row.folder ? folders.get(nameKey(row.folder)) : ''}|${nameKey(row.deck)}`
    const have = new Set(byKey.keys())
    for (const { row, choice } of jobs) {
      if (choice === 'skip' || !row.deck) continue
      // Замена оставляет слово в его колоде, новая колода не нужна
      if (choice === 'replace' && have.has(bareKey(row.ar))) continue
      have.add(bareKey(row.ar))
      if (row.folder && !folders.has(nameKey(row.folder))) folders.set(nameKey(row.folder), await createFolder(row.folder))
      if (!decks.has(deckKey(row))) {
        decks.set(deckKey(row), await createDeck(row.deck, row.folder ? folders.get(nameKey(row.folder))! : null))
      }
    }
    const deckFor = (row: ImportRow): string => {
      const id = row.deck ? decks.get(deckKey(row)) : fallbackDeckId
      if (!id) throw new Error('Не выбрана колода')
      return id
    }

    const touched = new Set<string>()
    const toPut = new Map<string, Word>()
    const newProgress: Progress[] = []

    for (const { row, choice } of jobs) {
      if (choice === 'skip') {
        result.skipped++
        continue
      }
      const fields = {
        ar: row.ar, ru: row.ru, type: row.type, plural: row.plural, present: row.present, masdar: row.masdar,
        example: row.example, exampleRu: row.exampleRu,
        place: row.example ? autoPlace(row.example, row) : null,
      }
      const key = bareKey(row.ar)
      const twins = byKey.get(key) ?? []
      const twin = twins.find((w) => sameWithHarakat(w.ar, row.ar)) ?? twins[0]
      let word: Word
      if (choice === 'replace' && twin) {
        // Слово остаётся на своём месте, прогресс и ⭐ сохраняются
        word = { ...(toPut.get(twin.id) ?? twin), ...fields, updatedAt: t }
        byKey.set(key, twins.map((w) => (w.id === word.id ? word : w)))
        result.replaced++
      } else {
        const deckId = deckFor(row)
        const order = (orders.get(deckId) ?? 0) + 1
        orders.set(deckId, order)
        word = { ...fields, id: newId(), deckId, order, hasImage: 0, starred: 0, paused: 0, updatedAt: t, deleted: 0 }
        byKey.set(key, [...twins, word])
        newProgress.push(emptyProgress(word.id))
        touched.add(deckId)
        result.added++
      }
      toPut.set(word.id, word)
    }

    await db.words.bulkPut([...toPut.values()])
    await db.progress.bulkAdd(newProgress)
    await repartition([...touched], (await loadSettings()).newPerDay)
    result.unplaced = [...toPut.values()].filter((w) => w.example && w.place === null).map((w) => w.id)
  })
  return result
}
