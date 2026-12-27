import 'fake-indexeddb/auto'
import { Dexie } from 'dexie'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeBackup, readBackup, restoreBackup } from '../src/db/backup.ts'
import {
  addSentence, allSentences, answerSprint, deleteSentence, hardWords, loadStats, offerWord, saveRecord, todayMistakes, updateSentence,
} from '../src/db/practice.ts'
import { answer, currentStreak, dayPlan, loadStudy, pauseIn, undo } from '../src/db/runs.ts'
import { db, openDb } from '../src/db/schema.ts'
import { loadSettings } from '../src/db/settings.ts'
import * as store from '../src/db/store.ts'
import { TRIAL_WORDS } from '../src/db/trial.ts'
import { addDays, today } from '../src/rules/day.ts'
import { EMPTY_MARK, growth, stageOf, type Mark } from '../src/rules/ladder.ts'
import { canBuild, phraseWords, sameOrder, scrambled } from '../src/rules/phrase.ts'
import type { Move, Run } from '../src/rules/run.ts'
import { dayStats, niceTop, percentRight, stageCounts } from '../src/rules/stats.ts'
import { HARD_RUN, HOME_LESSON, homeState, lessonUrl, nextFresh, offersOf, PHRASE_RUN, startRun, testUrl, TODAY_RUN, viewDeck } from '../src/study.ts'

const D0 = '2027-01-01'
const on = (step: number, more: Partial<Mark> = {}): Mark => ({ ...EMPTY_MARK, step, due: D0, startedAt: 1, ...more })
const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646

describe('Рост слова', () => {
  it('🌱 ступень 1, 🌿 2–4, 🌳 5–7', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((step) => stageOf({ step }))).toEqual([null, 'sprout', 'herb', 'herb', 'herb', 'tree', 'tree', 'tree'])
  })
  it('растёт только при переходе на новую стадию и когда выучено', () => {
    expect(growth(on(1), D0)).toEqual({ from: 'sprout', to: 'herb', learned: false })
    expect(growth(on(2), D0)).toBeNull()
    expect(growth(on(4), D0)).toEqual({ from: 'herb', to: 'tree', learned: false })
    expect(growth(on(5), D0)).toBeNull()
    expect(growth(on(6), D0)).toEqual({ from: 'tree', to: 'tree', learned: true })
    expect(growth(on(7), D0)).toBeNull()
    expect(growth(on(0, { known: 1 }), D0)).toEqual({ from: null, to: 'tree', learned: true })
  })
})

describe('Числа прогресса', () => {
  const a = (day: string, wordId: string, kind: string, ok: 0 | 1 = 1) => ({ day, wordId, kind, ok })
  it('30 дней вместе с сегодняшним, пустые дни на месте', () => {
    const list = dayStats([a(D0, 'x', 'new'), a(D0, 'x', 'new'), a(D0, 'y', 'repeat', 0), a(D0, 'y', 'again'), a('2026-12-03', 'z', 'new'), a('2026-12-02', 'z', 'new')], D0)
    expect(list).toHaveLength(30)
    expect(list.at(-1)).toEqual({ day: D0, fresh: 1, repeats: 1 })
    expect(list[0]).toEqual({ day: '2026-12-03', fresh: 1, repeats: 0 })
    expect(list.slice(1, -1).every((d) => d.fresh + d.repeats === 0)).toBe(true)
  })
  it('процент: «Уже знаю» не считается, без ответов числа нет', () => {
    expect(percentRight([])).toBeNull()
    expect(percentRight([a(D0, 'x', 'known')])).toBeNull()
    expect(percentRight([a(D0, 'x', 'known'), a(D0, 'x', 'test', 0), a(D0, 'x', 'repeat'), a(D0, 'x', 'sprint')])).toBe(67)
  })
  it('выученное слово остаётся среди 🌳', () =>
    expect(stageCounts([0, 1, 1, 3, 5, 7].map((step) => ({ step })))).toEqual({ sprout: 2, herb: 1, tree: 2, learned: 1 }))
  it('верх шкалы круглый и делится пополам', () => {
    expect([0, 1, 4, 5, 9, 11, 21, 80, 81, 130].map(niceTop)).toEqual([4, 4, 4, 6, 10, 20, 40, 80, 100, 200])
  })
})

describe('Переведи предложение', () => {
  it('знаки препинания не подсказывают место, харакаты остаются', () => {
    expect(phraseWords('هَلْ كَتَبَ ، الطَّالِبُ الدَّرْسَ؟')).toEqual(['هَلْ', 'كَتَبَ', 'الطَّالِبُ', 'الدَّرْسَ'])
    expect(phraseWords('«قَالَ:» نَعَمْ.')).toEqual(['قَالَ', 'نَعَمْ'])
    for (const w of TRIAL_WORDS) expect(phraseWords(w.example).join(' ')).toBe(w.example)
  })
  it('нужны перевод и не меньше трёх слов', () => {
    expect(canBuild({ example: 'الْبَابُ مَفْتُوحٌ', exampleRu: 'Дверь открыта' })).toBe(false)
    expect(canBuild({ example: 'هٰذَا بَيْتٌ كَبِيرٌ', exampleRu: '' })).toBe(false)
    expect(canBuild({ example: 'هٰذَا بَيْتٌ كَبِيرٌ', exampleRu: 'Это большой дом' })).toBe(true)
  })
  it('слова никогда не стоят сразу в верном порядке', () => {
    const list = ['ا', 'ب', 'ت']
    for (let i = 1; i < 200; i++) {
      const out = scrambled(list, seeded(i))
      expect(sameOrder(out, list)).toBe(false)
      expect([...out].sort()).toEqual([...list].sort())
    }
    expect(scrambled(['ا', 'ا', 'ا'])).toEqual(['ا', 'ا', 'ا'])
  })
})

// ---------- База ----------

const letters = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي'
const draft = (deckId: string, i: number, more: Partial<store.WordDraft> = {}): store.WordDraft => ({
  deckId, ar: `${letters[i % 28]}${letters[(i * 3 + 1) % 28]}${letters[Math.floor(i / 28)]}`, ru: `слово ${i}`, type: null, plural: '', present: '', masdar: '', example: '', exampleRu: '', place: null, starred: 0, ...more,
})
async function deck(name: string, n: number, from = 0, more: Partial<store.WordDraft> = {}) {
  const id = await store.createDeck(name, null)
  for (let i = 0; i < n; i++) await store.addWord(draft(id, from + i, more))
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
const send = async (run: Run, move: Move) => {
  // Ответы идут один за другим, а не в одну миллисекунду
  vi.setSystemTime(Date.now() + 1000)
  return (await answer(run.id, run.tasks[0]!.k, move))!
}
async function play(run: Run, decide = right): Promise<Run> {
  while (!run.finished) run = await send(run, decide(run))
  return run
}
const ids = async (deckId: string) => (await store.deckWords(deckId)).map((w) => w.id)
const mark = async (id: string) => (await db.progress.get(id))!
const setDay = (d: string) => vi.setSystemTime(new Date(`${d}T12:00:00`))
const started = (list: string[], step = 1, due = '2027-03-01') => db.progress.bulkUpdate(list.map((key) => ({ key, changes: { step, due, startedAt: 1 } })))

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  setDay(D0)
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('Переход и копия', () => {
  it('база с этапа 2 открывается, слова и журнал на месте', async () => {
    const old = new Dexie('perehod3')
    old.version(1).stores({ folders: 'id', decks: 'id, folderId', words: 'id, deckId', pictures: 'id', progress: 'id, due', settings: 'key' })
    old.version(2).stores({ answers: 'id, day, wordId', days: 'id', runs: 'id' })
    await old.table('words').add({ id: 'w', deckId: 'd', ar: 'بيت', ru: 'дом', updatedAt: 1, deleted: 0 })
    await old.table('answers').add({ id: 'a', wordId: 'w', day: D0, at: 1, kind: 'new', ok: 1, updatedAt: 1, deleted: 0 })
    await old.table('days').add({ id: D0, state: 'done', updatedAt: 1, deleted: 0 })
    old.close()
    const next = openDb('perehod3')
    expect([await next.words.count(), await next.answers.count(), await next.days.count(), await next.sentences.count()]).toEqual([1, 1, 1, 0])
    next.close()
  })
  it('свои предложения и рекорд есть в копии, копия с этапа 2 читается', async () => {
    const [w] = await ids(await deck('A', 1))
    await addSentence(w!, '  هٰذَا   بَيْتٌ ')
    await saveRecord('ru-ar', 12)
    const text = JSON.stringify(await makeBackup())
    await db.sentences.clear()
    await db.settings.clear()
    await restoreBackup(readBackup(text))
    expect((await allSentences()).map((s) => s.text)).toEqual(['هٰذَا بَيْتٌ'])
    expect((await loadSettings()).records).toEqual({ 'ar-ru': 0, 'ru-ar': 12 })
    const old = JSON.parse(text)
    old.format = 2
    delete old.sentences
    await restoreBackup(readBackup(JSON.stringify(old)))
    expect(await allSentences()).toEqual([])
    expect(await store.allWords()).toHaveLength(1)
  })
})

describe('Отложенные слова', () => {
  it('нигде не появляются, после возврата назначены на сегодня', async () => {
    const d = await deck('A', 8)
    const [a, b] = await ids(d)
    await started([a!], 3, '2027-01-20')
    await store.setPaused(a!, 1)
    await store.setPaused(b!, 1)
    for (const url of [HOME_LESSON, testUrl(d, true)]) {
      const run = await begin(url)
      expect([...run.learn, ...run.words]).toHaveLength(6)
      expect(JSON.stringify(run)).not.toContain(a)
      expect(JSON.stringify(run)).not.toContain(b)
    }
    await store.setPaused(a!, 0)
    await store.setPaused(b!, 0)
    expect(await mark(a!)).toMatchObject({ step: 3, due: D0 })
    // Неначатое слово просто снова новое
    expect(await mark(b!)).toMatchObject({ step: 0, due: null })
  })
  it('отложили на «Знакомстве»: вместо слова берётся следующее', async () => {
    const d = await deck('A', 12)
    const list = await ids(d)
    let run = await begin(HOME_LESSON)
    const next = await nextFresh(run)
    expect(next).toBe(list[10])
    run = (await pauseIn('lesson', list[0]!, next))!
    expect((await db.words.get(list[0]!))!.paused).toBe(1)
    expect(run.tasks[0]).toMatchObject({ t: 'meet', id: list[10] })
    expect(run.learn).toHaveLength(10)
    run = await play(run)
    expect(new Set(run.learned)).toEqual(new Set(list.slice(1, 11)))
    expect((await dayPlan(today(), await loadSettings(), await loadStudy())).done).toBe(true)
  })
  it('отложили последнее слово урока: день засчитан, «Отменить» снимает отметку', async () => {
    const d = await deck('A', 2)
    const [a, b] = await ids(d)
    let run = await begin(HOME_LESSON)
    while (run.tasks.length > 1 || run.tasks[0]!.t !== 'card') run = await send(run, right(run))
    const last = (run.tasks[0] as { id: string }).id
    run = (await pauseIn('lesson', last, null))!
    expect(run.finished).toBe(true)
    expect(run.learned).toEqual([last === a ? b : a])
    expect(await currentStreak(D0)).toBe(1)
    await undo('lesson')
    expect(await currentStreak(D0)).toBe(0)
  })
  it('отложенное неначатое слово не мешает пройти колоду', async () => {
    const d = await deck('A', 11)
    const list = await ids(d)
    await store.setPaused(list[3]!, 1)
    await play(await begin(HOME_LESSON))
    const view = await viewDeck((await store.getAlive('deck', d))!)
    expect(view.started).toBe(10)
    expect(view.parts.map((p) => p.state)).toEqual(['done', 'done'])
    expect(offersOf(view).test).toBe(true)
  })
})

describe('День засчитан', () => {
  it('отменили последний ответ и ответили снова: день засчитан', async () => {
    await deck('A', 2)
    let run = await begin(HOME_LESSON)
    run = await play(run)
    expect(await currentStreak(D0)).toBe(1)
    await undo('lesson')
    expect(await currentStreak(D0)).toBe(0)
    await play((await db.runs.get('lesson'))!.run)
    expect(await currentStreak(D0)).toBe(1)
  })
})

describe('Важные', () => {
  it('«Учить только важные»: только отмеченные, выбранная колода не меняется', async () => {
    const d = await deck('A', 5)
    const other = await deck('B', 5, 40)
    await play(await begin(lessonUrl({ kind: 'deck', id: d })))
    const [x, y] = await ids(other)
    await store.setStar(x!, 1)
    await store.setStar(y!, 1)
    const run = await begin(lessonUrl({ kind: 'starred' }))
    expect(run.learn).toEqual([x, y])
    expect((await loadSettings()).current).toEqual({ kind: 'deck', id: d })
    await play(run)
    expect(await startRun(lessonUrl({ kind: 'starred' }))).toEqual({ nothing: { why: 'waiting', next: '2027-01-02', target: { kind: 'starred' } } })
  })
  it('важных нет: урок не начинается', async () => {
    await deck('A', 3)
    expect(await why(lessonUrl({ kind: 'starred' }))).toBe('empty')
  })
})

describe('Ошибки дня и трудные', () => {
  const wrongFirst = (n: number) => {
    let left = n
    return (run: Run): Move => (left-- > 0 ? { a: 'answer', ok: false } : right(run))
  }
  it('ошибки из теста попадают в список и уходят после верного ответа, ступень прежняя', async () => {
    const d = await deck('A', 3)
    const list = await ids(d)
    await started(list, 2)
    await play(await begin(testUrl(d, true)), wrongFirst(2))
    let found = await todayMistakes(D0, await loadStudy())
    expect(found).toHaveLength(2)
    expect(found.every((m) => !m.fixed)).toBe(true)
    const run = await begin(TODAY_RUN)
    expect(new Set(run.words)).toEqual(new Set(found.map((m) => m.word.id)))
    // Первый ответ неверный: слово вернётся, пока не ответят верно
    await play(run, wrongFirst(1))
    found = await todayMistakes(D0, await loadStudy())
    expect(found.map((m) => m.fixed)).toEqual([true, true])
    expect(await why(TODAY_RUN)).toBe('none')
    for (const id of list) expect(await mark(id)).toMatchObject({ step: 2, due: '2027-03-01' })
    // Новая ошибка после исправления возвращает слово
    vi.setSystemTime(Date.now() + 1000)
    await answerSprint(list[0]!, false, true, D0)
    expect((await todayMistakes(D0, await loadStudy())).filter((m) => !m.fixed).map((m) => m.word.id)).toEqual([list[0]])
    // Новый день: список пуст
    expect(await todayMistakes(addDays(D0, 1), await loadStudy())).toEqual([])
  })
  it('верный повтор в самом уроке ошибку из списка не убирает', async () => {
    const d = await deck('A', 1)
    const [w] = await ids(d)
    await started([w!], 2, D0)
    await play(await begin(HOME_LESSON), wrongFirst(1))
    expect((await todayMistakes(D0, await loadStudy())).map((m) => m.fixed)).toEqual([false])
  })
  it('три ошибки: слово трудное, видно на Главной; три верных занятия: ушло', async () => {
    const d = await deck('A', 1)
    const [w] = await ids(d)
    await started([w!], 2)
    for (let i = 0; i < 3; i++) await play(await begin(testUrl(d, true)), wrongFirst(1))
    expect(hardWords(await loadStudy()).map((h) => h.word.id)).toEqual([w])
    expect((await homeState(await loadSettings())).hard).toBe(1)
    for (let i = 0; i < 3; i++) {
      expect((await mark(w!)).streak).toBe(i)
      await play(await begin(HARD_RUN))
    }
    expect(hardWords(await loadStudy())).toEqual([])
    expect(await why(HARD_RUN)).toBe('none')
    expect(await mark(w!)).toMatchObject({ step: 2, errors: 0 })
  })
  it('отложенное трудное слово в списке не показывается', async () => {
    const [w] = await ids(await deck('A', 1))
    await db.progress.update(w!, { step: 1, startedAt: 1, errors: 5 })
    await store.setPaused(w!, 1)
    expect(hardWords(await loadStudy())).toEqual([])
  })
})

describe('Практика', () => {
  it('«Переведи предложение» берёт только начатые слова с подходящим примером', async () => {
    const good = await deck('A', 12, 0, { example: 'هٰذَا بَيْتٌ كَبِيرٌ', exampleRu: 'Это большой дом' })
    await deck('B', 3, 40, { example: 'هٰذَا بَيْتٌ كَبِيرٌ', exampleRu: 'Это большой дом' })
    const short = await deck('C', 2, 60, { example: 'هٰذَا بَيْتٌ', exampleRu: 'Это дом' })
    expect(await why(PHRASE_RUN)).toBe('none')
    await started([...(await ids(good)), ...(await ids(short))])
    const run = await begin(PHRASE_RUN)
    expect(run.words).toHaveLength(10)
    const allowed = new Set(await ids(good))
    expect(run.words.every((id) => allowed.has(id))).toBe(true)
    const end = await play(run, (r) => ({ a: 'answer', ok: r.done > 0 }))
    expect(end.wrong).toHaveLength(1)
    expect((await db.answers.toArray()).every((a) => a.kind === 'phrase')).toBe(true)
  })
  it('спринт: расписание прежнее, счётчики и рекорд меняются', async () => {
    const [w] = await ids(await deck('A', 1))
    await started([w!], 4)
    await answerSprint(w!, false, true, D0)
    await answerSprint(w!, false, false, D0)
    expect(await mark(w!)).toMatchObject({ step: 4, due: '2027-03-01', errors: 1, streak: 0 })
    expect(await db.answers.count()).toBe(2)
    expect(await saveRecord('ar-ru', 0)).toBe(false)
    expect(await saveRecord('ar-ru', 7)).toBe(true)
    expect(await saveRecord('ar-ru', 7)).toBe(false)
    expect(await saveRecord('ru-ar', 3)).toBe(true)
    expect((await loadSettings()).records).toEqual({ 'ar-ru': 7, 'ru-ar': 3 })
  })
  it('своё предложение: предлагает начатые слова, сначала те, где предложений меньше', async () => {
    const list = await ids(await deck('A', 4))
    expect(await offerWord(await loadStudy(), null)).toBeNull()
    await started(list.slice(0, 3))
    await addSentence(list[0]!, 'ا')
    await addSentence(list[1]!, 'ب')
    expect((await offerWord(await loadStudy(), null))!.id).toBe(list[2])
    expect((await offerWord(await loadStudy(), list[2]!))!.id).not.toBe(list[2])
    const [s] = await allSentences()
    await updateSentence(s!.id, ' تَمَّ ')
    expect((await db.sentences.get(s!.id))!.text).toBe('تَمَّ')
    await deleteSentence(s!.id)
    expect(await allSentences()).toHaveLength(1)
  })
  it('прогресс: стадии, дни, процент', async () => {
    const d = await deck('A', 4)
    await play(await begin(HOME_LESSON))
    const s = await loadStats(D0)
    expect(s).toMatchObject({ total: 4, percent: 100, streak: 1, stages: { sprout: 4, herb: 0, tree: 0, learned: 0 } })
    expect(s.days.at(-1)).toEqual({ day: D0, fresh: 4, repeats: 0 })
    setDay('2027-01-02')
    await play(await begin(lessonUrl({ kind: 'deck', id: d })))
    const next = await loadStats('2027-01-02')
    expect(next.days.at(-1)).toEqual({ day: '2027-01-02', fresh: 0, repeats: 4 })
    expect(next.stages.herb).toBe(4)
    expect(next.streak).toBe(2)
  })
})
