import { freeDays, streak, type DayState } from '../rules/day.ts'
import { isDue, isFresh, lateness, planDay, type Mark } from '../rules/ladder.ts'
import { pairGroups } from '../rules/quiz.ts'
import { applyChange, step, type Context, type Move, type Run, type RunKind } from '../rules/run.ts'
import { db, type Answer, type Progress, type Word } from './schema.ts'
import { loadSettings, saveSetting, type Settings } from './settings.ts'
import { allWords, progressOf, setPaused } from './store.ts'

/** Всё, что можно учить: без удалённых и отложенных. */
export interface Study {
  words: Word[]
  progress: Map<string, Progress>
}

export async function loadStudy(): Promise<Study> {
  const words = (await allWords()).filter((w) => !w.paused)
  return { words, progress: new Map((await db.progress.toArray()).map((p) => [p.id, p])) }
}

const answersOf = async (day: string): Promise<Answer[]> => (await db.answers.where('day').equals(day).toArray()).filter((a) => !a.deleted)

export interface DayPlan {
  day: string
  /** Сколько повторить и сколько новых осталось на сегодня. */
  repeats: number
  fresh: number
  overload: boolean
  /** Делать сегодня больше нечего. */
  done: boolean
  /** Все слова, у которых подошёл срок: сначала самые просроченные. */
  due: string[]
  /** Сколько неначатых слов осталось всего. */
  freshLeft: number
  learnedToday: number
  /** Слова с ошибкой за сегодня. */
  wrongToday: number
}

export async function dayPlan(day: string, s: Settings, study: Study): Promise<DayPlan> {
  const answers = await answersOf(day)
  const learnedToday = new Set(answers.filter((a) => a.kind === 'new').map((a) => a.wordId)).size
  const marks = study.words.flatMap((w) => study.progress.get(w.id) ?? [])
  const due = marks
    .filter((p) => isDue(p, day))
    .map((p) => ({ id: p.id, late: lateness(p, day) }))
    .sort((a, b) => b.late - a.late)
    .map((x) => x.id)
  const freshLeft = marks.filter(isFresh).length
  const plan = planDay({
    due: due.length,
    repeatedToday: answers.filter((a) => a.kind === 'repeat').length,
    learnedToday,
    newPerDay: s.newPerDay,
    extra: s.extra?.day === day ? s.extra.count : 0,
  })
  const fresh = Math.min(plan.fresh, freshLeft)
  return {
    day, repeats: plan.repeats, fresh, overload: plan.overload, due, freshLeft, learnedToday,
    done: study.words.length > 0 && plan.repeats === 0 && fresh === 0,
    wrongToday: new Set(answers.filter((a) => !a.ok).map((a) => a.wordId)).size,
  }
}

/** «Ещё 5 слов» сверх того, что уже выучено сегодня. */
export async function addExtra(day: string): Promise<void> {
  const s = await loadSettings()
  const { learnedToday } = await dayPlan(day, s, await loadStudy())
  await saveSetting('extra', { day, count: Math.max(0, learnedToday - s.newPerDay) + 5 })
}

// ---------- Дни подряд ----------

const dayStates = async () => new Map<string, DayState>((await db.days.toArray()).filter((d) => !d.deleted).map((d) => [d.id, d.state]))

export const currentStreak = async (day: string) => streak(await dayStates(), day)

/** При открытии приложения: отмечает прошедшие дни, когда заниматься было нечем. */
export async function closeDays(day: string): Promise<void> {
  await db.transaction('rw', [db.days, db.words, db.progress], async () => {
    const last = [...(await dayStates()).keys()].filter((d) => d < day).sort().at(-1)
    if (!last) return
    const study = await loadStudy()
    const marks = study.words.flatMap((w) => study.progress.get(w.id) ?? [])
    const dues = marks.flatMap((p) => p.due ?? []).sort()
    const free = freeDays(last, day, marks.some(isFresh), dues[0] ?? null)
    // Дата нарочно старая: если в этот день занимались на другом телефоне, победит та запись
    await db.days.bulkPut(free.map((id) => ({ id, state: 'free' as const, updatedAt: 1, deleted: 0 as const })))
  })
}

// ---------- Занятие ----------

const runTables = [db.runs, db.words, db.progress, db.answers, db.days, db.settings] as const

const contextFor = (words: Map<string, Word>): Context => ({
  pairs: (ids) => pairGroups(ids.flatMap((id) => words.get(id) ?? [])),
})

export const contextOf = (list: Word[]) => contextFor(new Map(list.map((w) => [w.id, w])))

export const saveRun = (run: Run) => db.runs.put({ id: run.id, run, undo: null, undone: 0, updatedAt: Date.now() })

const markOf = ({ step, due, startedAt, errors, streak, known }: Progress): Mark => ({ step, due, startedAt, errors, streak, known })

/** Урок закончен и план дня выполнен: день засчитан. */
async function closeIfDone(run: Run, at: number): Promise<boolean> {
  if (run.id !== 'lesson' || !run.finished) return false
  const today = await db.days.get(run.day)
  if (today?.state === 'done' && !today.deleted) return false
  if (!(await dayPlan(run.day, await loadSettings(), await loadStudy())).done) return false
  await db.days.put({ id: run.day, state: 'done', updatedAt: at, deleted: 0 })
  return true
}

/**
 * Ответ: меняет слово, пишет в журнал и сразу сохраняет место в занятии. Всё или ничего.
 * k: номер задания, на которое отвечали. Второе нажатие по тому же заданию ничего не делает.
 */
export async function answer(kind: RunKind, k: number, move: Move): Promise<Run | null> {
  return db.transaction('rw', runTables, async () => {
    const row = await db.runs.get(kind)
    if (!row) return null
    const before = row.run
    if (before.tasks[0]?.k !== k) return before
    const need = [...new Set([...before.learn, ...before.words])]
    const words = new Map((await db.words.bulkGet(need)).flatMap((w) => (w ? [[w.id, w] as const] : [])))
    const { run, changes } = step(before, move, contextFor(words))
    const at = Date.now()

    if (move.a === 'drop') {
      const closed = await closeIfDone(run, at)
      await db.runs.put({ ...row, run, undo: row.undo && { ...row.undo, dayClosed: row.undo.dayClosed || closed }, updatedAt: at })
      return run
    }
    const old = [...(await progressOf(changes.map((c) => c.id))).values()]
    await db.progress.bulkPut(
      old.map((p) => ({ ...p, ...changes.filter((c) => c.id === p.id).reduce((m, c) => applyChange(m, c, run.day, at), markOf(p)), updatedAt: at })),
    )
    const log = changes.flatMap((c): Answer[] =>
      c.log ? [{ id: crypto.randomUUID(), wordId: c.id, day: run.day, at, kind: c.log, ok: c.ok ? 1 : 0, updatedAt: at, deleted: 0 }] : [],
    )
    await db.answers.bulkAdd(log)

    const dayClosed = await closeIfDone(run, at)
    await db.runs.put({ ...row, run, undo: { run: before, progress: old, answers: log.map((a) => a.id), dayClosed }, updatedAt: at })
    return run
  })
}

/** ⏸ Откладывает слово и сразу убирает его из занятия. next: какое новое слово взять вместо него на «Знакомстве». */
export async function pauseIn(kind: RunKind, id: string, next: string | null): Promise<Run | null> {
  return db.transaction('rw', runTables, async () => {
    await setPaused(id, 1)
    const first = (await db.runs.get(kind))?.run.tasks[0]
    return first ? answer(kind, first.k, { a: 'drop', id, next }) : null
  })
}

/** Возвращает слово и занятие к тому, что было до последнего ответа. */
export async function undo(kind: RunKind): Promise<void> {
  await db.transaction('rw', runTables, async () => {
    const row = await db.runs.get(kind)
    if (!row?.undo) return
    const updatedAt = Date.now()
    const { run, progress, answers, dayClosed } = row.undo
    for (const p of progress) await db.progress.update(p.id, { ...markOf(p), updatedAt })
    await db.answers.bulkUpdate(answers.map((key) => ({ key, changes: { deleted: 1 as const, updatedAt } })))
    if (dayClosed) await db.days.update(run.day, { deleted: 1, updatedAt })
    await db.runs.put({ ...row, run, undo: null, undone: row.undone + 1, updatedAt })
  })
}
