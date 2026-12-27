import { isDue, isFresh, lateness, planDay, type Mark } from './ladder.ts'

/** План дня. Одинаково считается в приложении и на сервере, когда тот пишет напоминание. */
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
  repeatedToday: number
  /** Слова с ошибкой за сегодня. */
  wrongToday: number
}

/** «Ещё 5 слов»: действует только в тот день, когда нажали. */
export type Extra = { day: string; count: number } | null

export function makePlan(
  day: string,
  s: { newPerDay: number; extra: Extra },
  marks: (Mark & { id: string })[],
  answers: { wordId: string; kind: string; ok: 0 | 1 }[],
): DayPlan {
  const learnedToday = new Set(answers.filter((a) => a.kind === 'new').map((a) => a.wordId)).size
  const repeatedToday = answers.filter((a) => a.kind === 'repeat').length
  const due = marks
    .filter((p) => isDue(p, day))
    .map((p) => ({ id: p.id, late: lateness(p, day) }))
    .sort((a, b) => b.late - a.late)
    .map((x) => x.id)
  const freshLeft = marks.filter(isFresh).length
  const plan = planDay({ due: due.length, repeatedToday, learnedToday, newPerDay: s.newPerDay, extra: s.extra?.day === day ? s.extra.count : 0 })
  const fresh = Math.min(plan.fresh, freshLeft)
  return {
    day, repeats: plan.repeats, fresh, overload: plan.overload, due, freshLeft, learnedToday, repeatedToday,
    done: marks.length > 0 && plan.repeats === 0 && fresh === 0,
    wrongToday: new Set(answers.filter((a) => !a.ok).map((a) => a.wordId)).size,
  }
}
