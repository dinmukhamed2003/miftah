import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/schema.ts'
import { loadSettings } from '../src/db/settings.ts'
import * as store from '../src/db/store.ts'
import { makeBackup, readBackup, restoreBackup } from '../src/db/backup.ts'
import type { ImportRow } from '../src/rules/importPlan.ts'

const draft = (deckId: string, ar: string, ru = 'x'): store.WordDraft => ({
  deckId, ar, ru, type: null, plural: '', present: '', masdar: '', example: '', exampleRu: '', place: null, starred: 0,
})
const row = (ar: string, ru: string, deck = '', folder = '', example = ''): ImportRow => ({
  line: 1, folder, deck, ar, ru, example, exampleRu: '', type: null, plural: '', present: '', masdar: '',
})
const letters = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي'
const parts = async (deckId: string) => {
  const words = await store.deckWords(deckId)
  const p = await store.progressOf(words.map((w) => w.id))
  return words.map((w) => p.get(w.id)!.part)
}

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('База на телефоне', () => {
  it('пробная колода появляется один раз и не возвращается после удаления', async () => {
    await store.seedTrialDeck()
    await store.seedTrialDeck()
    const decks = await store.allDecks()
    expect(decks.map((d) => d.name)).toEqual(['Пробная колода'])
    expect((await store.deckWords(decks[0]!.id)).every((w) => w.place !== null)).toBe(true)
    await store.deleteDeck(decks[0]!.id)
    await store.seedTrialDeck()
    expect(await store.allDecks()).toEqual([])
    expect(await store.allWords()).toEqual([])
  })

  it('деление на части при добавлении, удалении и смене числа слов', async () => {
    const d = await store.createDeck('1/1', null)
    for (let i = 0; i < 12; i++) await store.addWord(draft(d, letters[i]! + letters[i + 1]!))
    expect(await parts(d)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2])
    const first = (await store.deckWords(d))[0]!
    await db.progress.update(first.id, { startedAt: 1, step: 1 })
    await store.setNewPerDay(5)
    expect(await parts(d)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2])
    await store.deleteWord((await store.deckWords(d))[11]!.id)
    expect(await parts(d)).toHaveLength(11)
  })

  it('правка слова не сбрасывает прогресс, перенос меняет колоду', async () => {
    const a = await store.createDeck('A', null)
    const b = await store.createDeck('B', null)
    const id = await store.addWord(draft(a, 'بيت'))
    await db.progress.update(id, { step: 3, startedAt: 5, due: '2027-01-01', errors: 2 })
    await store.updateWord(id, draft(b, 'بَيْتٌ', 'дом'))
    expect(await db.progress.get(id)).toMatchObject({ step: 3, startedAt: 5, due: '2027-01-01', errors: 2, part: 1 })
    expect(await store.deckWords(a)).toHaveLength(0)
    expect(await store.deckWords(b)).toHaveLength(1)
  })

  it('удаление папки: только папка или вместе с колодами', async () => {
    const f = await store.createFolder('БЯ 2')
    const d = await store.createDeck('1/16', f)
    await store.addWord(draft(d, 'بيت'))
    await store.deleteFolder(f, false)
    expect((await store.allDecks())[0]).toMatchObject({ id: d, folderId: null })
    const g = await store.createFolder('Ещё')
    await store.moveDeck(d, g)
    await store.deleteFolder(g, true)
    expect(await store.allDecks()).toHaveLength(0)
    expect(await store.allWords()).toHaveLength(0)
  })

  it('загрузка из Excel: папки, колоды, повторы, место в примере', async () => {
    const own = await store.createDeck('Моя', null)
    const old = await store.addWord(draft(own, 'بَيْتٌ', 'дом'))
    await db.progress.update(old, { step: 4, startedAt: 1 })
    const res = await store.importWords(
      [
        { row: row('بَيْتٌ', 'дом, жилище', '1/2', 'БЯ'), choice: 'replace' },
        { row: row('كِتَابٌ', 'книга', '1/2', 'БЯ', 'قَرَأْتُ الْكِتَابَ'), choice: 'add' },
        { row: row('قَلَمٌ', 'ручка', '1/10', 'бя', 'هٰذَا بَابٌ'), choice: 'add' },
        { row: row('بَابٌ', 'дверь'), choice: 'add' },
        { row: row('بَابٌ', 'дверь'), choice: 'skip' },
      ],
      own,
    )
    expect(res).toMatchObject({ added: 3, replaced: 1, skipped: 1 })
    expect(res.unplaced).toHaveLength(1)
    expect((await store.allFolders()).map((f) => f.name)).toEqual(['БЯ'])
    expect((await store.allDecks()).map((d) => d.name).sort()).toEqual(['1/10', '1/2', 'Моя'])
    expect(await db.words.get(old)).toMatchObject({ ru: 'дом, жилище', deckId: own })
    expect(await db.progress.get(old)).toMatchObject({ step: 4 })
    expect((await store.allWords()).find((w) => w.ru === 'книга')!.place).toBe(1)
  })

  it('замена не создаёт пустую колоду', async () => {
    const own = await store.createDeck('Моя', null)
    await store.addWord(draft(own, 'بيت', 'дом'))
    await store.importWords([{ row: row('بَيْتٌ', 'дом', 'Лишняя', 'Лишняя'), choice: 'replace' }], null)
    expect((await store.allDecks()).map((d) => d.name)).toEqual(['Моя'])
    expect(await store.allFolders()).toEqual([])
  })

  it('ошибка посреди загрузки ничего не оставляет', async () => {
    await expect(store.importWords([{ row: row('بيت', 'дом', 'Новая'), choice: 'add' }, { row: row('باب', 'дверь'), choice: 'add' }], null)).rejects.toThrow()
    expect(await store.allDecks()).toHaveLength(0)
    expect(await store.allWords()).toHaveLength(0)
  })

  // Большой файл: Dexie теряет транзакцию, если внутри много ожиданий без обращений к базе
  const many = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      row: row(letters[i % 28]! + letters[Math.floor(i / 28) % 28]! + letters[Math.floor(i / 784)]!, `слово ${i}`, `Колода ${i % 17}`, 'Большая'),
      choice: 'add' as const,
    }))

  it('1200 слов загружаются за один раз', async () => {
    expect((await store.importWords(many(1200), null)).added).toBe(1200)
    expect(await store.allWords()).toHaveLength(1200)
    expect(await store.allDecks()).toHaveLength(17)
    expect((await db.progress.toArray()).every((p) => p.part !== null)).toBe(true)
  })

  it('сбой в конце большого файла ничего не оставляет', async () => {
    await expect(store.importWords([...many(1200), { row: row('بيت', 'дом'), choice: 'add' }], null)).rejects.toThrow()
    expect(await store.allWords()).toHaveLength(0)
    expect(await store.allDecks()).toHaveLength(0)
    expect(await store.allFolders()).toHaveLength(0)
  })

  it('копия и восстановление возвращают всё, включая картинки, прогресс и настройки', async () => {
    await store.seedTrialDeck()
    const d = await store.createDeck('1/1', await store.createFolder('БЯ'))
    const data = new Uint8Array([1, 2, 250, 0, 255]).buffer
    const id = await store.addWord(draft(d, 'بيت', 'дом'), { data, mime: 'image/jpeg' })
    await db.progress.update(id, { step: 5, startedAt: 1, due: '2027-02-02' })
    await store.setNewPerDay(15)
    const text = JSON.stringify(await makeBackup())
    await store.deleteDeck(d)
    await store.setNewPerDay(5)
    await restoreBackup(readBackup(text))
    expect(await store.allWords()).toHaveLength(11)
    expect(await db.progress.get(id)).toMatchObject({ step: 5, due: '2027-02-02' })
    expect([...new Uint8Array((await db.pictures.get(id))!.data)]).toEqual([1, 2, 250, 0, 255])
    expect((await loadSettings()).newPerDay).toBe(15)
  })

  it('чужой или испорченный файл не принимается', () => {
    expect(() => readBackup('привет')).toThrow('не читается')
    expect(() => readBackup('{"app":"other"}')).toThrow('не копия')
    expect(() => readBackup('{"app":"miftah","format":99}')).toThrow('более новой')
    expect(() => readBackup('{"app":"miftah","format":1,"words":[]}')).toThrow('повреждена')
  })
})
