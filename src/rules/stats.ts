import { addDays } from './day.ts'
import { stageOf, TOP_STEP, type Stage } from './ladder.ts'

/** Числа для экрана «Прогресс». */

export const CHART_DAYS = 30

interface Logged {
  day: string
  wordId: string
  kind: string
  ok: 0 | 1
}

export interface DayStat {
  day: string
  /** Сколько новых слов выучено. */
  fresh: number
  repeats: number
}

/** По дню на каждый из последних n дней, вместе с сегодняшним. Пустые дни тоже есть. */
export function dayStats(answers: readonly Logged[], now: string, n = CHART_DAYS): DayStat[] {
  const fresh = new Map<string, Set<string>>()
  const repeats = new Map<string, number>()
  for (const a of answers) {
    if (a.kind === 'new') fresh.set(a.day, (fresh.get(a.day) ?? new Set()).add(a.wordId))
    if (a.kind === 'repeat') repeats.set(a.day, (repeats.get(a.day) ?? 0) + 1)
  }
  return Array.from({ length: n }, (_, i) => {
    const day = addDays(now, i - n + 1)
    return { day, fresh: fresh.get(day)?.size ?? 0, repeats: repeats.get(day) ?? 0 }
  })
}

/** Процент верных ответов. «Уже знаю» это не ответ. null: ответов не было. */
export function percentRight(answers: readonly Logged[]): number | null {
  const real = answers.filter((a) => a.kind !== 'known')
  return real.length === 0 ? null : Math.round((real.filter((a) => a.ok).length / real.length) * 100)
}

export type StageCounts = Record<Stage, number> & { learned: number }

export function stageCounts(marks: readonly { step: number }[]): StageCounts {
  const out: StageCounts = { sprout: 0, herb: 0, tree: 0, learned: 0 }
  for (const m of marks) {
    const s = stageOf(m)
    if (s) out[s]++
    if (m.step === TOP_STEP) out.learned++
  }
  return out
}

/** Верх шкалы: круглое чётное число, чтобы и середина была целой. */
export function niceTop(max: number): number {
  for (let ten = 1; ; ten *= 10) for (const k of [4, 6, 8, 10, 20]) if (k * ten >= max) return k * ten
}
