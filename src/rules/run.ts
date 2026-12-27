import { alreadyKnown, count, learned, met, repeatAnswer, type Mark } from './ladder.ts'
import type { Random } from './quiz.ts'
import { shuffled } from './quiz.ts'

/**
 * Ход занятия: урок, тест, общее повторение, экзамен, практика.
 * Чистые правила: состояние + ответ → новое состояние и что изменить у слов.
 * Состояние целиком хранится в базе, поэтому прерванный урок продолжается с того же места.
 */

/** mistakes: «Повторить ошибки» после теста; today: «Ошибки дня»; hard: «Повторить трудные»; phrase: «Переведи предложение». */
export type RunKind = 'lesson' | 'test' | 'review' | 'exam' | 'mistakes' | 'today' | 'hard' | 'phrase'
export type Role = 'repeat' | 'again' | 'drill' | 'recall' | 'quiz' | 'exam'
export type Direction = 'ar-ru' | 'ru-ar'

type Question =
  | { t: 'gap' | 'write' | 'card' | 'build'; id: string; role: Role; check?: boolean }
  | { t: 'choice'; id: string; role: Role; dir: Direction; check?: boolean }
type Draft =
  | Question
  | { t: 'meet'; id: string }
  | { t: 'pairs'; ids: string[]; role: Role }
  /** Метка: когда до неё дошли, превращается в «Выбор из 4» и «Пары». */
  | { t: 'drill'; ids: string[] }
  /** Метка: карточки по всем новым словам урока. */
  | { t: 'recall' }
/** k: номер задания, чтобы двойное нажатие не засчитало два ответа. */
export type Task = Draft & { k: number }

export interface Run {
  id: RunKind
  key: string
  day: string
  address: string
  title: string
  tasks: Task[]
  nextK: number
  /** Сколько заданий пройдено: для полоски. */
  done: number
  /** Новые слова урока. */
  learn: string[]
  learned: string[]
  repeated: number
  /** Все слова теста, повторения или экзамена. */
  words: string[]
  /** Что уже засчитано слову за это занятие. */
  seen: Record<string, 'ok' | 'err'>
  /** Слова с ошибками. */
  wrong: string[]
  finished: boolean
}

export type Move =
  | { a: 'met' }
  | { a: 'known'; next: string | null }
  | { a: 'answer'; ok: boolean }
  | { a: 'pair'; id: string; ok: boolean }
  /** Слово удалили или отложили во время занятия. next: новое слово вместо отложенного на «Знакомстве». */
  | { a: 'drop'; id: string; next?: string | null }

export type LogKind = 'repeat' | 'again' | 'drill' | 'new' | 'known' | 'test' | 'review' | 'exam' | 'today' | 'hard' | 'phrase' | 'sprint'

export interface Change {
  id: string
  /** met, known, learned, repeat меняют ступень; count меняет только счётчики. */
  how: 'met' | 'known' | 'learned' | 'repeat' | 'count'
  ok: boolean
  /** Засчитать ошибку или верный ответ в счётчики трудных слов. */
  counts: boolean
  log: LogKind | null
}

export interface Context {
  pairs: (ids: string[]) => string[][]
  rnd?: Random
}

const BLOCK = 10

interface Start {
  id: RunKind
  key: string
  day: string
  address: string
  title: string
}

function create(s: Start, drafts: Draft[], rest: Partial<Run>, ctx: Context): Run {
  return settle(
    {
      ...s, tasks: drafts.map((d, i) => ({ ...d, k: i + 1 })), nextK: drafts.length + 1, done: 0,
      learn: [], learned: [], repeated: 0, words: [], seen: {}, wrong: [], finished: false, ...rest,
    },
    ctx,
  )
}

export interface Repeat {
  id: string
  exercise: 'gap' | 'write'
  /** Проверка слова, про которое сказали «Уже знаю». */
  check: boolean
}

export function startLesson(s: Omit<Start, 'id'>, repeats: Repeat[], fresh: string[], ctx: Context): Run {
  const drafts: Draft[] = repeats.map((r) => ({ t: r.exercise, id: r.id, role: 'repeat', check: r.check }))
  for (let i = 0; i < fresh.length; i += BLOCK) {
    const ids = fresh.slice(i, i + BLOCK)
    drafts.push(...ids.map((id): Draft => ({ t: 'meet', id })), { t: 'drill', ids })
  }
  if (fresh.length > 0) drafts.push({ t: 'recall' })
  return create({ ...s, id: 'lesson' }, drafts, { learn: fresh }, ctx)
}

/** По кругу, пока на каждое слово не ответят верно. */
export const startLoop = (s: Start, list: { id: string; t: 'card' | 'choice' | 'gap' | 'write' }[], ctx: Context): Run =>
  create(
    s,
    list.map(({ id, t }): Draft => (t === 'choice' ? { t, id, role: 'exam', dir: 'ar-ru' } : { t, id, role: 'exam' })),
    { words: list.map((w) => w.id) },
    ctx,
  )

/** Карточки по кругу, пока все слова не отмечены «Знаю». */
export const startCards = (s: Start, ids: string[], ctx: Context): Run => startLoop(s, ids.map((id) => ({ id, t: 'card' })), ctx)

/** «Переведи предложение»: каждое по одному разу. */
export const startPhrases = (s: Start, ids: string[], ctx: Context): Run =>
  create(s, ids.map((id) => ({ t: 'build', id, role: 'quiz' })), { words: ids }, ctx)

/** Тест и общее повторение: вопросы вперемешку из четырёх упражнений, каждое слово один раз. */
export function startQuiz(s: Start, words: { id: string; canGap: boolean }[], ctx: Context): Run {
  const list = shuffled(words, ctx.rnd)
  const share = list.length < 4 ? 0 : Math.max(2, Math.round(list.length / 4))
  const groups = ctx.pairs(list.slice(0, share).map((w) => w.id))
  const paired = new Set(groups.flat())
  const rest = list.filter((w) => !paired.has(w.id))
  const gaps = new Set(rest.filter((w) => w.canGap).slice(0, Math.ceil(rest.length / 3)).map((w) => w.id))
  let n = 0
  const single = rest.map((w): Draft => {
    if (gaps.has(w.id)) return { t: 'gap', id: w.id, role: 'quiz' }
    n++
    if (n % 2 === 1) return { t: 'write', id: w.id, role: 'quiz' }
    return { t: 'choice', id: w.id, role: 'quiz', dir: n % 4 === 0 ? 'ru-ar' : 'ar-ru' }
  })
  const pairs = groups.map((ids): Draft => ({ t: 'pairs', ids, role: 'quiz' }))
  return create(s, shuffled([...single, ...pairs], ctx.rnd), { words: list.map((w) => w.id) }, ctx)
}

/** Раскрывает метки в начале очереди. */
function settle(run: Run, ctx: Context): Run {
  const tasks = [...run.tasks]
  let nextK = run.nextK
  const add = (list: Draft[]) => tasks.unshift(...list.map((d) => ({ ...d, k: nextK++ })))
  for (;;) {
    const first = tasks[0]
    if (first?.t === 'drill') {
      tasks.shift()
      const ask = (dir: Direction) => shuffled(first.ids, ctx.rnd).map((id): Draft => ({ t: 'choice', id, dir, role: 'drill' }))
      add([...ask('ar-ru'), ...ask('ru-ar'), ...ctx.pairs(first.ids).map((ids): Draft => ({ t: 'pairs', ids, role: 'drill' }))])
    } else if (first?.t === 'recall') {
      tasks.shift()
      add(shuffled(run.learn, ctx.rnd).map((id) => ({ t: 'card', id, role: 'recall' })))
    } else if (first?.t === 'pairs' && first.ids.length === 0) {
      tasks.shift()
    } else break
  }
  return { ...run, tasks, nextK, finished: tasks.length === 0 }
}

/** Куда вернуть слово после ошибки, чтобы оно встретилось ещё раз в этом же занятии. */
function returnTo(tasks: Task[], q: Question): number {
  if (q.role === 'again') {
    const end = tasks.findIndex((t) => !('role' in t) || (t.role !== 'repeat' && t.role !== 'again'))
    return Math.min(3, end < 0 ? tasks.length : end)
  }
  if (q.role === 'drill' && q.t === 'choice') {
    const end = tasks.findIndex((t) => t.t !== 'choice' || t.role !== 'drill' || t.dir !== q.dir)
    return end < 0 ? tasks.length : end
  }
  return tasks.length
}

export function step(run: Run, move: Move, ctx: Context): { run: Run; changes: Change[] } {
  const [task, ...rest] = run.tasks
  if (!task) return { run, changes: [] }

  if (move.a === 'drop') {
    const gone = (id: string) => id !== move.id
    const next = task.t === 'meet' && task.id === move.id ? move.next : null
    const swap = (ids: string[]) => ids.flatMap((id) => (gone(id) ? [id] : next ? [next] : []))
    const tasks = run.tasks.flatMap((t): Task[] =>
      'ids' in t ? [{ ...t, ids: swap(t.ids) }] : 'id' in t && t.id === move.id ? [] : [t],
    )
    if (next) tasks.unshift({ t: 'meet', id: next, k: run.nextK })
    return {
      run: settle({ ...run, tasks, nextK: run.nextK + 1, learn: swap(run.learn), words: run.words.filter(gone), wrong: run.wrong.filter(gone) }, ctx),
      changes: [],
    }
  }

  if (task.t === 'meet') {
    if (move.a === 'met') {
      const change: Change = { id: task.id, how: 'met', ok: true, counts: false, log: null }
      return { run: settle({ ...run, tasks: rest, done: run.done + 1 }, ctx), changes: [change] }
    }
    if (move.a !== 'known') return { run, changes: [] }
    // Вместо известного слова берётся следующее
    const swap = (ids: string[]) => ids.flatMap((id) => (id !== task.id ? [id] : move.next ? [move.next] : []))
    const tasks: Task[] = rest.map((t) => (t.t === 'drill' ? { ...t, ids: swap(t.ids) } : t))
    if (move.next) tasks.unshift({ t: 'meet', id: move.next, k: run.nextK })
    const change: Change = { id: task.id, how: 'known', ok: true, counts: false, log: 'known' }
    return { run: settle({ ...run, tasks, nextK: run.nextK + 1, learn: swap(run.learn) }, ctx), changes: [change] }
  }

  let id: string
  let ok: boolean
  let role: Role
  let tasks = rest
  let nextK = run.nextK
  /** Задание пройдено и в этом занятии больше не вернётся. */
  let passed: boolean
  if (task.t === 'pairs') {
    if (move.a !== 'pair' || !task.ids.includes(move.id)) return { run, changes: [] }
    ;({ id, ok } = move)
    role = task.role
    passed = ok
    tasks = [ok ? { ...task, ids: task.ids.filter((x) => x !== id) } : task, ...rest]
  } else {
    if (move.a !== 'answer' || task.t === 'drill' || task.t === 'recall') return { run, changes: [] }
    id = task.id
    ok = move.ok
    role = task.role
    passed = ok || role === 'quiz' || task.check === true
    if (!passed) {
      const again = { ...task, role: role === 'repeat' ? ('again' as const) : role, k: nextK++ }
      tasks = [...rest]
      tasks.splice(returnTo(rest, again), 0, again)
    }
  }

  const before = run.seen[id]
  const finishesWord = role === 'recall' && ok
  const change: Change = {
    id,
    how: role === 'repeat' ? 'repeat' : finishesWord ? 'learned' : 'count',
    ok,
    // За занятие не больше одной ошибки и одного верного ответа на слово
    counts: ok ? before === undefined : before !== 'err',
    log: role === 'repeat' ? 'repeat' : role === 'again' ? 'again' : finishesWord ? 'new' : run.id === 'lesson' ? 'drill' : run.id === 'mistakes' ? 'exam' : run.id,
  }
  return {
    run: settle(
      {
        ...run, tasks, nextK,
        done: run.done + (passed ? 1 : 0),
        repeated: run.repeated + (role === 'repeat' ? 1 : 0),
        learned: finishesWord ? [...run.learned, id] : run.learned,
        seen: ok && before ? run.seen : { ...run.seen, [id]: ok ? 'ok' : 'err' },
        wrong: ok || run.wrong.includes(id) ? run.wrong : [...run.wrong, id],
      },
      ctx,
    ),
    changes: [change],
  }
}

/** Что ответ меняет у слова. */
export function applyChange(m: Mark, c: Change, day: string, now: number): Mark {
  const next =
    c.how === 'met' ? met(m, now)
    : c.how === 'known' ? alreadyKnown(m, day, now)
    : c.how === 'learned' ? learned(m, day, now)
    : c.how === 'repeat' ? repeatAnswer(m, c.ok, day)
    : m
  return c.counts ? count(next, c.ok) : next
}

/** Сколько заданий ещё впереди, вместе с нераскрытыми метками. */
export const remaining = (run: Run) =>
  run.tasks.reduce((n, t) => n + (t.t === 'drill' ? t.ids.length * 3 : t.t === 'recall' ? run.learn.length : t.t === 'pairs' ? t.ids.length : 1), 0)

/** Процент верных: слово верно, если в нём не было ошибок. */
export const score = (run: Run) =>
  run.words.length === 0 ? 0 : Math.round(((run.words.length - run.wrong.length) / run.words.length) * 100)
