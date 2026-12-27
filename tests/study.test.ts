import { describe, expect, it } from 'vitest'
import { addDays, dayOf, daysBetween, freeDays, streak, type DayState } from '../src/rules/day.ts'
import {
  alreadyKnown, count, EMPTY_MARK, INTERVALS, isDue, isHard, lateness, learned, planDay, repeatAnswer, repeatExercise, type Mark,
} from '../src/rules/ladder.ts'
import { checkWriting, confusable, meanings, pairGroups, pickOptions, realExercise, spellings, type QuizWord } from '../src/rules/quiz.ts'
import {
  applyChange, remaining, score, startCards, startLesson, startQuiz, step, type Change, type Context, type Move, type Run,
} from '../src/rules/run.ts'
import { TRIAL_WORDS } from '../src/db/trial.ts'

const D0 = '2027-01-01'
const on = (step: number, more: Partial<Mark> = {}): Mark => ({ ...EMPTY_MARK, step, due: D0, startedAt: 1, ...more })
const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646

describe('Лестница повторений', () => {
  it('все ответы верные: дни 1, 4, 11, 25, 55, 145, 325', () => {
    let m = learned(EMPTY_MARK, D0, 1)
    const days: number[] = []
    for (let i = 0; i < 7; i++) {
      days.push(daysBetween(D0, m.due!))
      m = repeatAnswer(m, true, m.due!)
    }
    expect(days).toEqual([1, 4, 11, 25, 55, 145, 325])
    expect(m.step).toBe(7)
  })
  it('ошибка на ступени 5: ступень 3, через 7 дней', () =>
    expect(repeatAnswer(on(5), false, D0)).toMatchObject({ step: 3, due: addDays(D0, 7) }))
  it('ошибка на ступенях 2 и 1: ступень 1, завтра', () => {
    for (const s of [1, 2]) expect(repeatAnswer(on(s), false, D0)).toMatchObject({ step: 1, due: addDays(D0, 1) })
  })
  it('на ступени 7 верный ответ оставляет на ступени 7, через 180 дней', () =>
    expect(repeatAnswer(on(7), true, D0)).toMatchObject({ step: 7, due: addDays(D0, 180) }))
  it('«Уже знаю»: проверка письмом через 30 дней, потом ступень 7 или снова новое', () => {
    const m = alreadyKnown(EMPTY_MARK, D0, 1)
    expect(m).toMatchObject({ due: addDays(D0, 30), known: 1 })
    expect(repeatExercise(m)).toBe('write')
    expect(repeatAnswer(m, true, m.due!)).toMatchObject({ step: 7, known: 0, due: addDays(m.due!, 180) })
    expect(repeatAnswer(m, false, m.due!)).toEqual(EMPTY_MARK)
  })
  it('упражнение по ступени', () => expect([1, 2, 3, 4, 5, 6, 7].map((s) => repeatExercise(on(s)))).toEqual(['gap', 'gap', 'gap', 'write', 'write', 'write', 'write']))
  it('самые просроченные относительно своего срока идут первыми', () => {
    const day = addDays(D0, 2)
    expect(lateness(on(1), day)).toBeGreaterThan(lateness(on(7, { due: addDays(D0, -8) }), day))
    expect(isDue(on(1), D0)).toBe(true)
    expect(isDue(on(1), addDays(D0, -1))).toBe(false)
  })
})

describe('Трудные слова', () => {
  it('3 ошибки: трудное, потом 3 верных подряд: уже нет', () => {
    let m = on(3)
    for (const ok of [false, true, false, true, true, false]) m = count(m, ok)
    expect(isHard(m)).toBe(true)
    m = count(count(m, true), true)
    expect(isHard(m)).toBe(true)
    m = count(m, true)
    expect(m).toMatchObject({ errors: 0, streak: 0 })
  })
  it('ошибка посреди верных начинает счёт заново', () => {
    let m = on(1, { errors: 3 })
    for (const ok of [true, true, false, true, true]) m = count(m, ok)
    expect(isHard(m)).toBe(true)
  })
})

describe('План дня', () => {
  const load = { due: 0, repeatedToday: 0, learnedToday: 0, newPerDay: 10, extra: 0 }
  it('95 на повторение при 10 в день: 80 и ни одного нового', () => {
    expect(planDay({ ...load, due: 95 })).toEqual({ repeats: 80, fresh: 0, overload: true })
    // И посреди дня новые не появляются
    expect(planDay({ ...load, due: 15, repeatedToday: 80 })).toEqual({ repeats: 0, fresh: 0, overload: true })
  })
  it('ровно предел: новые ещё даём', () => expect(planDay({ ...load, due: 80 })).toEqual({ repeats: 80, fresh: 10, overload: false }))
  it('дневное число общее, «Ещё 5 слов» добавляет', () => {
    expect(planDay({ ...load, learnedToday: 4 }).fresh).toBe(6)
    expect(planDay({ ...load, learnedToday: 10 }).fresh).toBe(0)
    expect(planDay({ ...load, learnedToday: 10, extra: 5 }).fresh).toBe(5)
  })
})

describe('День', () => {
  it('2:59 и 3:00: разные дни', () => {
    expect(dayOf(new Date(2027, 0, 10, 2, 59))).toBe('2027-01-09')
    expect(dayOf(new Date(2027, 0, 10, 3, 0))).toBe('2027-01-10')
    expect(dayOf(new Date(2027, 0, 1, 1, 30))).toBe('2026-12-31')
  })
  it('перевод часов и високосный год не сбивают счёт', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(daysBetween('2027-03-27', '2027-03-29')).toBe(2)
  })
  it('дней подряд', () => {
    const days = new Map<string, DayState>([['2027-01-01', 'done'], ['2027-01-03', 'done'], ['2027-01-04', 'free'], ['2027-01-05', 'done']])
    expect(streak(days, '2027-01-05')).toBe(2)
    expect(streak(days, '2027-01-06')).toBe(2)
    expect(streak(days, '2027-01-07')).toBe(0)
  })
  it('день, когда заниматься нечем, цепочку не рвёт', () => {
    expect(freeDays('2027-01-01', '2027-01-05', false, '2027-01-04')).toEqual(['2027-01-02', '2027-01-03'])
    expect(freeDays('2027-01-01', '2027-01-05', true, null)).toEqual([])
    expect(freeDays('2027-01-01', '2027-01-03', false, null)).toEqual(['2027-01-02'])
  })
})

const w = (id: string, ar: string, ru: string, type = 'ism', deckId = 'd'): QuizWord => ({ id, ar, ru, type, deckId })
const house = w('1', 'بَيْتٌ', 'дом')
const home = w('2', 'مَنْزِلٌ', 'Дом, жилище')
const words = TRIAL_WORDS.map((t, i) => w(`t${i}`, t.ar, t.ru, t.type))

describe('Варианты ответов', () => {
  it('два слова «дом» не стоят рядом', () => {
    expect(confusable(house, home)).toBe(true)
    for (let i = 1; i < 60; i++) {
      const list = pickOptions(house, [...words, home], seeded(i))!
      expect(list).toHaveLength(4)
      expect(list.filter((x) => meanings(x.ru).includes('дом'))).toEqual([house])
      for (const g of pairGroups([house, home, ...words], seeded(i))) expect(g.includes('1') && g.includes('2')).toBe(false)
    }
  })
  it('сначала та же колода и тот же тип', () => {
    const same = [w('a', 'ا', 'а'), w('b', 'ب', 'б'), w('c', 'ت', 'в')]
    const other = [w('x', 'ث', 'г', 'ism', 'e'), w('y', 'ج', 'д', 'fil')]
    expect(pickOptions(house, [...other, ...same], seeded(3))!.map((x) => x.id).sort()).toEqual(['1', 'a', 'b', 'c'])
  })
  it('меньше четырёх подходящих: карточка', () => {
    expect(pickOptions(house, [house, home, words[0]!, words[1]!])).toBeNull()
    expect(realExercise('gap', true, false)).toBe('card')
    expect(realExercise('gap', false, true)).toBe('choice')
    expect(realExercise('gap', true, true)).toBe('gap')
    expect(realExercise('write', false, false)).toBe('write')
  })
  it('пары: до 5 в группе, без одиночек', () => {
    for (const n of [2, 5, 6, 10]) {
      const g = pairGroups(words.slice(0, n), seeded(n))
      expect(g.every((x) => x.length >= 2 && x.length <= 5)).toBe(true)
      expect(new Set(g.flat()).size).toBe(n)
    }
    expect(pairGroups(words.slice(0, 1))).toEqual([])
  })
})

describe('Письмо', () => {
  const school = w('3', 'مَدْرَسَةٌ', 'школа')
  const book = w('4', 'كِتَابٌ', 'книга')
  it('без харакатов и с удлинением: верно', () => {
    expect(checkWriting('كتاب', book, [book])).toBe('exact')
    expect(checkWriting(' كتـــاب ', book, [book])).toBe('exact')
  })
  it('مدرسه вместо مَدْرَسَةٌ: верно, но показать правильное', () => expect(checkWriting('مدرسه', school, [school])).toBe('soft'))
  it('другое слово с тем же переводом: не ошибка', () => {
    expect(checkWriting('منزل', house, [house, home])).toBe('other')
    expect(checkWriting('كتاب', house, [house, home, book])).toBe('wrong')
    expect(checkWriting('', house, [house, home])).toBe('wrong')
  })
  it('несколько написаний в одном поле и предлог рядом с глаголом', () => {
    expect(spellings('قَارُورَةٌ / قَوَارِيرُ ; زُجَاجَةٌ / ات')).toEqual(['قَارُورَةٌ', 'زُجَاجَةٌ'])
    const two = w('5', 'قَارُورَةٌ / قَوَارِيرُ ; زُجَاجَةٌ / ات', 'бутылка')
    expect(checkWriting('زجاجة', two, [two])).toBe('exact')
    const both = w('7', 'وَصَلَ (и) وُصُولُ', 'прибыть')
    for (const x of ['وصل', 'وصل وصول']) expect(checkWriting(x, both, [both])).toBe('exact')
    // Написал всё, что стоит на карточке, или слово вместе с множественным числом: тоже верно
    const many = w('10', 'نَقْصٌ/ نَقَائِصُ ; عَيْبٌ / عُيُوبٌ', 'недостаток')
    for (const x of ['نقص', 'عيب', 'نقص نقائص', 'نقص / نقائص', 'عيب عيوب', 'نقص/ نقائص ; عيب / عيوب', 'نقص عيب']) {
      expect(checkWriting(x, many, [many]), x).toBe('exact')
    }
    for (const x of ['نقائص', 'عيوب']) expect(checkWriting(x, many, [many]), x).toBe('wrong')
    expect(checkWriting('تخصص ب في', w('11', 'تَخَصَّصَ ب; في', 'специализироваться'), [])).toBe('exact')
    expect(checkWriting('في', w('8', 'تَخَصَّصَ ب; في', 'специализироваться'), [])).toBe('wrong')
    expect(checkWriting('في', w('9', 'فِي', 'в'), [])).toBe('exact')
    const verb = w('6', 'اِشْتَكَى مِن', 'жаловался', 'fil')
    expect(checkWriting('اشتكى من', verb, [verb])).toBe('exact')
    expect(checkWriting('اشتكى', verb, [verb])).toBe('soft')
  })
})

// ---------- Ход занятия ----------

const ctx: Context = { pairs: (ids) => (ids.length > 1 ? [ids.slice(0, 5), ids.slice(5)].filter((g) => g.length > 1) : []), rnd: seeded(7) }
const base = { key: 'urok', day: D0, address: 'urok', title: 'Урок' }

/** Проходит занятие до конца, отвечая по правилу. */
function play(run: Run, decide: (run: Run) => Move): { run: Run; changes: Change[]; kinds: string[] } {
  const changes: Change[] = []
  const kinds: string[] = []
  for (let i = 0; !run.finished; i++) {
    if (i > 2000) throw new Error('Занятие не кончается')
    const t = run.tasks[0]!
    kinds.push(t.t + ('dir' in t ? `:${t.dir}` : ''))
    const r = step(run, decide(run), ctx)
    run = r.run
    changes.push(...r.changes)
  }
  return { run, changes, kinds }
}
const right = (run: Run): Move => {
  const t = run.tasks[0]!
  return t.t === 'meet' ? { a: 'met' } : t.t === 'pairs' ? { a: 'pair', id: t.ids[0]!, ok: true } : { a: 'answer', ok: true }
}
const uniq = (list: string[]) => list.filter((x, i) => x !== list[i - 1])
const ids = (n: number, p = 'n') => Array.from({ length: n }, (_, i) => `${p}${i}`)

describe('Урок', () => {
  it('порядок: повторение, знакомство, выбор в обе стороны, пары, карточки', () => {
    const run = startLesson(base, [{ id: 'r', exercise: 'gap', check: false }], ids(10), ctx)
    expect(remaining(run)).toBe(1 + 10 + 30 + 10)
    const { kinds, run: end, changes } = play(run, right)
    expect(uniq(kinds)).toEqual(['gap', 'meet', 'choice:ar-ru', 'choice:ru-ar', 'pairs', 'card'])
    expect(end.done).toBe(51)
    expect([...end.learned].sort()).toEqual(ids(10).sort())
    expect(changes.filter((c) => c.how === 'learned')).toHaveLength(10)
    expect(changes.filter((c) => c.how === 'repeat').map((c) => c.id)).toEqual(['r'])
  })
  it('25 новых: знакомство и упражнения блоками до 10, карточки общие в конце', () => {
    const { kinds } = play(startLesson(base, [], ids(25), ctx), right)
    expect(uniq(kinds)).toEqual([...Array(3).fill(['meet', 'choice:ar-ru', 'choice:ru-ar', 'pairs']).flat(), 'card'])
    expect(kinds.filter((k) => k === 'card')).toHaveLength(25)
  })
  it('ошибка на повторении, потом верно: ступень меняет только первый ответ', () => {
    let run = startLesson(base, ids(3, 'r').map((id) => ({ id, exercise: 'gap' as const, check: false })), [], ctx)
    let m = on(5)
    let n = 0
    while (!run.finished) {
      const t = run.tasks[0]!
      const mine = 'id' in t && t.id === 'r0'
      const r = step(run, { a: 'answer', ok: !(mine && n++ < 2) }, ctx)
      for (const c of r.changes) if (c.id === 'r0') m = applyChange(m, c, D0, 1)
      run = r.run
    }
    expect(n).toBe(3)
    expect(m).toMatchObject({ step: 3, due: addDays(D0, 7), errors: 1, streak: 0 })
    expect(run.repeated).toBe(3)
  })
  it('«Не знаю» на карточке возвращает слово, пока не вспомнится', () => {
    let misses = 3
    const { run, changes } = play(startLesson(base, [], ids(2), ctx), (r) => {
      const t = r.tasks[0]!
      return t.t === 'card' && t.id === 'n0' && misses-- > 0 ? { a: 'answer', ok: false } : right(r)
    })
    expect(run.learned).toHaveLength(2)
    expect(changes.filter((c) => c.id === 'n0' && c.counts && !c.ok)).toHaveLength(1)
  })
  it('«Уже знаю»: берётся следующее, слово дальше не встречается', () => {
    const { run, changes } = play(startLesson(base, [], ids(3), ctx), (r) => {
      const t = r.tasks[0]!
      return t.t === 'meet' && t.id === 'n1' ? { a: 'known', next: 'zapas' } : right(r)
    })
    expect([...run.learned].sort()).toEqual(['n0', 'n2', 'zapas'])
    expect(changes.filter((c) => c.id === 'n1').map((c) => c.how)).toEqual(['known'])
  })
  it('все слова «Уже знаю», запаса нет: урок просто кончается', () => {
    const { run } = play(startLesson(base, [], ids(2), ctx), () => ({ a: 'known', next: null }))
    expect(run).toMatchObject({ finished: true, learned: [], learn: [] })
  })
  it('проверка слова «Уже знаю»: после ошибки в этом занятии не возвращается', () => {
    const { run, kinds } = play(startLesson(base, [{ id: 'z', exercise: 'write', check: true }], [], ctx), () => ({ a: 'answer', ok: false }))
    expect(kinds).toEqual(['write'])
    expect(run.wrong).toEqual(['z'])
  })
  it('слово удалили посреди урока: оно пропадает отовсюду', () => {
    let run = startLesson(base, [], ids(3), ctx)
    run = step(run, { a: 'drop', id: 'n1' }, ctx).run
    const { run: end } = play(run, right)
    expect([...end.learned].sort()).toEqual(['n0', 'n2'])
  })
  it('состояние переживает запись и чтение: урок продолжается с того же места', () => {
    let run = startLesson(base, [], ids(4), ctx)
    for (let i = 0; i < 6; i++) run = step(run, right(run), ctx).run
    const again = JSON.parse(JSON.stringify(run)) as Run
    expect(again).toEqual(run)
    expect(play(again, right).run.learned).toHaveLength(4)
  })
})

describe('Тест, повторение и экзамен', () => {
  const list = (n: number) => ids(n, 'w').map((id) => ({ id, canGap: true }))
  it('в тесте есть все четыре упражнения, каждое слово один раз', () => {
    const { kinds, changes, run } = play(startQuiz({ ...base, id: 'test' }, list(20), ctx), right)
    expect(new Set(kinds.map((k) => k.split(':')[0]))).toEqual(new Set(['gap', 'choice', 'write', 'pairs']))
    expect(changes.map((c) => c.id).sort()).toEqual(ids(20, 'w').sort())
    expect(score(run)).toBe(100)
  })
  it('расписание не меняется, ошибка считается', () => {
    const { run, changes } = play(startQuiz({ ...base, id: 'test' }, list(4).slice(0, 3), ctx), () => ({ a: 'answer', ok: false }))
    expect(changes.every((c) => c.how === 'count' && c.log === 'test')).toBe(true)
    expect(applyChange(on(5), changes[0]!, D0, 1)).toEqual(on(5, { errors: 1 }))
    expect(run.done).toBe(3)
    expect(score(run)).toBe(0)
  })
  it('ошибка в паре не проходит задание', () => {
    const run = startQuiz({ ...base, id: 'test' }, list(4), { ...ctx, pairs: (x) => [x] })
    const at = { ...run, tasks: run.tasks.filter((t) => t.t === 'pairs') }
    const t = at.tasks[0]!
    const id = t.t === 'pairs' ? t.ids[0]! : ''
    const miss = step(at, { a: 'pair', id, ok: false }, ctx).run
    expect(miss).toMatchObject({ done: 0, wrong: [id] })
    expect(step(miss, { a: 'pair', id, ok: true }, ctx).run).toMatchObject({ done: 1, wrong: [id] })
  })
  it('экзамен: «Не знаю» возвращает, пока все не «Знаю»', () => {
    let misses = 4
    const { run, kinds } = play(startCards({ ...base, id: 'exam' }, ids(5), ctx), () => ({ a: 'answer', ok: misses-- <= 0 }))
    expect(kinds).toHaveLength(9)
    expect(run.wrong).toHaveLength(4)
  })
  it('пустой список: сразу конец', () => expect(startCards({ ...base, id: 'exam' }, [], ctx).finished).toBe(true))
})

it('ступеней ровно семь', () => expect(INTERVALS).toHaveLength(8))
