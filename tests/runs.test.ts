import 'fake-indexeddb/auto'
import { Dexie } from 'dexie'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeBackup, readBackup, restoreBackup } from '../src/db/backup.ts'
import { addExtra, answer, closeDays, currentStreak, dayPlan, loadStudy, undo } from '../src/db/runs.ts'
import { db, openDb } from '../src/db/schema.ts'
import { loadSettings, saveSetting } from '../src/db/settings.ts'
import * as store from '../src/db/store.ts'
import { today } from '../src/rules/day.ts'
import type { Move, Run, RunKind } from '../src/rules/run.ts'
import { homeState, HOME_LESSON, lessonUrl, markPassed, mistakesUrl, nextFresh, offersOf, reviewUrl, startRun, testUrl, viewDeck } from '../src/study.ts'

const letters = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي'
const draft = (deckId: string, i: number): store.WordDraft => ({
  deckId, ar: `${letters[i % 28]}${letters[(i * 3 + 1) % 28]}${letters[Math.floor(i / 28)]}`, ru: `слово ${i}`, type: null, plural: '', present: '', masdar: '', example: '', exampleRu: '', place: null, starred: 0,
})
async function deck(name: string, n: number, from = 0, folder: string | null = null) {
  const id = await store.createDeck(name, folder)
  for (let i = 0; i < n; i++) await store.addWord(draft(id, from + i))
  return id
}
const begin = async (address: string): Promise<Run> => {
  const r = await startRun(address)
  if (!('run' in r)) throw new Error(`Занятие не началось: ${r.nothing.why}`)
  return r.run
}
const why = async (address: string) => {
  const r = await startRun(address)
  return 'nothing' in r ? r.nothing.why : 'началось'
}
const right = (run: Run): Move => {
  const t = run.tasks[0]!
  return t.t === 'meet' ? { a: 'met' } : t.t === 'pairs' ? { a: 'pair', id: t.ids[0]!, ok: true } : { a: 'answer', ok: true }
}
async function play(run: Run, decide = right): Promise<Run> {
  while (!run.finished) run = (await answer(run.id, run.tasks[0]!.k, decide(run)))!
  return run
}
const plan = async () => dayPlan(today(), await loadSettings(), await loadStudy())
const progress = async (deckId: string) => {
  const words = await store.deckWords(deckId)
  const map = await store.progressOf(words.map((w) => w.id))
  return words.map((w) => map.get(w.id)!)
}
const setDay = (d: string) => vi.setSystemTime(new Date(`${d}T12:00:00`))

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  setDay('2027-01-01')
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('Переход со старой версии', () => {
  it('слова, прогресс и колоды с этапа 1 остаются', async () => {
    const old = new Dexie('perehod')
    old.version(1).stores({ folders: 'id', decks: 'id, folderId', words: 'id, deckId', pictures: 'id', progress: 'id, due', settings: 'key' })
    await old.table('decks').add({ id: 'd', name: '1/1', folderId: null, updatedAt: 1, deleted: 0 })
    await old.table('words').bulkAdd(Array.from({ length: 1200 }, (_, i) => ({ id: `w${i}`, deckId: 'd', order: i, ar: 'بيت', ru: 'дом', updatedAt: 1, deleted: 0 })))
    await old.table('progress').bulkAdd(Array.from({ length: 1200 }, (_, i) => ({ id: `w${i}`, part: 1 + Math.floor(i / 10), step: 0, due: null, startedAt: null, errors: 0, streak: 0, updatedAt: 1, deleted: 0 })))
    await old.table('settings').add({ key: 'newPerDay', value: 15, updatedAt: 1 })
    old.close()
    const next = openDb('perehod')
    expect(await next.words.count()).toBe(1200)
    expect(await next.progress.get('w1199')).toMatchObject({ part: 120, known: 0 })
    expect(await next.progress.filter((p) => p.known === 0).count()).toBe(1200)
    expect(await next.decks.get('d')).toMatchObject({ name: '1/1', reviewed: [], tested: 0 })
    expect((await next.settings.get('newPerDay'))?.value).toBe(15)
    expect(await next.answers.count()).toBe(0)
    next.close()
  })
  it('копия с этапа 1 читается', async () => {
    const d = await deck('A', 3)
    const b = JSON.parse(JSON.stringify(await makeBackup()))
    b.format = 1
    delete b.answers
    delete b.days
    for (const p of b.progress) delete p.known
    for (const x of b.decks) { delete x.reviewed; delete x.tested }
    await restoreBackup(readBackup(JSON.stringify(b)))
    expect(await progress(d)).toHaveLength(3)
    expect((await db.progress.toArray()).every((p) => p.known === 0)).toBe(true)
    await play(await begin(HOME_LESSON))
    expect((await plan()).learnedToday).toBe(3)
  })
})

describe('Урок в базе', () => {
  it('первый урок: 10 слов на ступени 1, план дня выполнен', async () => {
    const d = await deck('A', 25)
    const run = await play(await begin(HOME_LESSON))
    expect(run.learned).toHaveLength(10)
    const list = await progress(d)
    expect(list.filter((p) => p.step === 1 && p.due === '2027-01-02')).toHaveLength(10)
    expect(list.slice(10).every((p) => p.startedAt === null)).toBe(true)
    expect(await plan()).toMatchObject({ done: true, learnedToday: 10, fresh: 0, freshLeft: 15 })
    expect(await currentStreak('2027-01-01')).toBe(1)
    expect(await why(HOME_LESSON)).toBe('enough')
    await addExtra(today())
    expect((await play(await begin(HOME_LESSON))).learned).toHaveLength(5)
    expect((await plan()).done).toBe(true)
  })

  it('на следующий день сначала повторение, потом новые', async () => {
    await deck('A', 25)
    await play(await begin(HOME_LESSON))
    setDay('2027-01-02')
    const run = await begin(HOME_LESSON)
    expect(run.tasks.slice(0, 10).every((t) => 'role' in t && t.role === 'repeat')).toBe(true)
    expect(run.learn).toHaveLength(10)
    await play(run)
    expect((await db.progress.toArray()).filter((p) => p.step === 2 && p.due === '2027-01-05')).toHaveLength(10)
    expect(await currentStreak('2027-01-02')).toBe(2)
  })

  it('прерванный урок: место сохранено, на другой день незаконченные идут первыми', async () => {
    const d = await deck('A', 25)
    let run = await begin(HOME_LESSON)
    for (let i = 0; i < 4; i++) run = (await answer('lesson', run.tasks[0]!.k, right(run)))!
    expect((await homeState(await loadSettings())).open).toEqual(run)
    setDay('2027-01-02')
    expect((await homeState(await loadSettings())).open).toBeNull()
    // Часть 1 начата, поэтому при другом источнике незаконченные слова всё равно впереди
    const other = await deck('B', 12, 100)
    await saveSetting('current', { kind: 'deck', id: other })
    const words = await store.deckWords(d)
    expect((await begin(HOME_LESSON)).learn.slice(0, 5)).toEqual([...words.slice(0, 4).map((w) => w.id), (await store.deckWords(other))[0]!.id])
  })

  it('двойное нажатие засчитывает один ответ', async () => {
    await deck('A', 5)
    const run = await begin(HOME_LESSON)
    const k = run.tasks[0]!.k
    await Promise.all([answer('lesson', k, { a: 'met' }), answer('lesson', k, { a: 'met' })])
    expect((await db.runs.get('lesson'))!.run.done).toBe(1)
  })

  it('«Отменить» возвращает ступень, срок, счётчики, журнал и день', async () => {
    const d = await deck('A', 1)
    await play(await begin(HOME_LESSON))
    const id = (await store.deckWords(d))[0]!.id
    for (const [ok, mark] of [[true, 2], [false, 3]] as const) {
      setDay('2027-03-01')
      await db.progress.update(id, { step: mark, due: '2027-02-20', errors: 2, streak: 1 })
      await db.days.clear()
      const before = await db.progress.get(id)
      const run = await begin(HOME_LESSON)
      const journal = async () => (await db.answers.toArray()).filter((a) => !a.deleted).length
      const n = await journal()
      await answer('lesson', run.tasks[0]!.k, { a: 'answer', ok })
      expect((await db.progress.get(id))!.step).not.toBe(mark)
      if (ok) expect(await currentStreak(today())).toBe(1)
      await undo('lesson')
      expect(await db.progress.get(id)).toEqual({ ...before, updatedAt: expect.any(Number) })
      expect(await journal()).toBe(n)
      expect(await currentStreak(today())).toBe(0)
      expect((await db.runs.get('lesson'))!.run).toEqual(run)
      await undo('lesson')
      expect((await db.runs.get('lesson'))!.run).toEqual(run)
    }
  })

  it('«Уже знаю» не входит в дневное число, берётся следующее слово', async () => {
    const d = await deck('A', 25)
    const run = await begin(HOME_LESSON)
    const next = await nextFresh(run)
    expect(next).toBe((await store.deckWords(d))[10]!.id)
    const end = await play((await answer('lesson', run.tasks[0]!.k, { a: 'known', next }))!)
    expect(end.learned).toHaveLength(10)
    expect((await progress(d))[0]).toMatchObject({ known: 1, step: 0, due: '2027-01-31' })
    expect(await plan()).toMatchObject({ learnedToday: 10, freshLeft: 14 })
  })

  it('95 на повторение: 80 самых просроченных, новых нет', async () => {
    const d = await deck('A', 100)
    const words = await store.deckWords(d)
    await db.progress.bulkUpdate(words.slice(0, 95).map((w, i) => ({ key: w.id, changes: { step: 1, startedAt: 1, due: i < 15 ? '2027-01-01' : '2026-12-20' } })))
    expect(await plan()).toMatchObject({ repeats: 80, fresh: 0, overload: true })
    const run = await begin(HOME_LESSON)
    expect(run.tasks).toHaveLength(80)
    expect(run.tasks.some((t) => 'id' in t && words.slice(0, 15).some((w) => w.id === t.id))).toBe(false)
    await play(run)
    expect(await plan()).toMatchObject({ repeats: 0, fresh: 0, done: true })
    expect(await why(HOME_LESSON)).toBe('overload')
  }, 20_000)

  it('из колоды повторяются только её слова, дневное число новых общее', async () => {
    const a = await deck('A', 12)
    const b = await deck('B', 12, 100)
    const wa = await store.deckWords(a)
    const wb = await store.deckWords(b)
    for (const w of [wa[0]!, wb[0]!]) await db.progress.update(w.id, { step: 2, startedAt: 1, due: '2027-01-01' })
    const run = await begin(lessonUrl({ kind: 'part', id: b, part: 2 }))
    expect(run.learn).toEqual(wb.slice(10).map((w) => w.id))
    expect(run.title).toBe('B, часть 2')
    await play(run)
    expect((await plan()).fresh).toBe(8)
    const next = await begin(lessonUrl({ kind: 'deck', id: b }))
    expect(next.tasks.filter((t) => 'role' in t && t.role === 'repeat').map((t) => 'id' in t && t.id)).toEqual([wb[0]!.id])
    expect(next.learn).toHaveLength(8)
  })

  it('папка: колоды по порядку чисел', async () => {
    const f = await store.createFolder('БЯ')
    const ten = await deck('1/10', 3, 0, f)
    const two = await deck('1/2', 3, 50, f)
    const run = await begin(lessonUrl({ kind: 'folder', id: f }))
    expect(run.learn).toEqual([...(await store.deckWords(two)), ...(await store.deckWords(ten))].map((w) => w.id))
  })

  it('отложенные слова не появляются нигде', async () => {
    const d = await deck('A', 6)
    const id = (await store.deckWords(d))[0]!.id
    await db.words.update(id, { paused: 1 })
    expect((await begin(HOME_LESSON)).learn).not.toContain(id)
    expect((await begin(testUrl(d, true))).words).toHaveLength(5)
  })

  it('всё начато и повторять рано', async () => {
    const d = await deck('A', 2)
    await play(await begin(HOME_LESSON))
    expect(await startRun(lessonUrl({ kind: 'deck', id: d }))).toMatchObject({ nothing: { why: 'waiting', next: '2027-01-02' } })
    expect(await why(lessonUrl({ kind: 'deck', id: 'net' }))).toBe('lost')
    expect(await why(lessonUrl({ kind: 'deck', id: await store.createDeck('пусто', null) }))).toBe('empty')
  })

  it('дни без дел не рвут цепочку, пропущенный день рвёт', async () => {
    await deck('A', 1)
    await play(await begin(HOME_LESSON))
    setDay('2027-01-02')
    await play(await begin(HOME_LESSON))
    setDay('2027-01-05')
    await closeDays(today())
    expect(await currentStreak(today())).toBe(2)
    await play(await begin(HOME_LESSON))
    expect(await currentStreak(today())).toBe(3)
    setDay('2027-01-20')
    await closeDays(today())
    expect(await currentStreak(today())).toBe(0)
  })
})

describe('Тест и общее повторение', () => {
  const finish = async (kind: RunKind, run: Run, ok: boolean) => {
    const end = await play(run, (r) => {
      const t = r.tasks[0]!
      return ok || t.t === 'pairs' ? right(r) : { a: 'answer', ok: false }
    })
    expect(end.id).toBe(kind)
    await markPassed(end)
    return end
  }
  it('тест не меняет ступени и сроки, ошибки можно повторить', async () => {
    const d = await deck('A', 30)
    await play(await begin(HOME_LESSON))
    const marks = async () => (await progress(d)).map((p) => [p.step, p.due, p.startedAt])
    const before = await marks()
    const end = await finish('test', await begin(testUrl(d, false)), false)
    expect(end.words).toHaveLength(20)
    expect(await marks()).toEqual(before)
    expect((await db.progress.toArray()).filter((p) => p.errors === 1)).toHaveLength(end.wrong.length)
    expect((await begin(mistakesUrl('test'))).words.sort()).toEqual([...end.wrong].sort())
  })
  it('после трёх частей повторение, после всей колоды тест', async () => {
    const d = await deck('A', 40)
    const offers = async () => offersOf(await viewDeck((await store.getAlive('deck', d))!))
    for (let day = 1; day <= 4; day++) {
      setDay(`2027-01-0${day}`)
      expect(await offers()).toMatchObject({ triple: null, test: false })
      await play(await begin(HOME_LESSON))
      if (day === 3) {
        expect(await offers()).toMatchObject({ triple: 1, test: false })
        const end = await finish('review', await begin(reviewUrl(d, 1)), true)
        expect(end.words).toHaveLength(30)
      }
    }
    expect(await offers()).toMatchObject({ triple: null, test: true })
    await finish('test', await begin(testUrl(d, false)), true)
    expect(await offers()).toMatchObject({ triple: null, test: false })
  }, 30_000)
})
