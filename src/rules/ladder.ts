import { addDays, daysBetween } from './day.ts'

/** Лестница повторений: через сколько дней повторить на каждой ступени. */
export const INTERVALS = [0, 1, 3, 7, 14, 30, 90, 180] as const
export const TOP_STEP = 7
const KNOWN_DAYS = 30
const HARD_AFTER = 3
export const EASY_AFTER = 3

export interface Mark {
  /** 0: ещё не выучено в первом уроке. */
  step: number
  due: string | null
  startedAt: number | null
  errors: number
  streak: number
  /** «Уже знаю»: ждёт одной проверки письмом. */
  known: 0 | 1
}

export const EMPTY_MARK: Mark = { step: 0, due: null, startedAt: null, errors: 0, streak: 0, known: 0 }

const onStep = (m: Mark, step: number, day: string): Mark => ({ ...m, step, due: addDays(day, INTERVALS[step]!) })

/** Первый ответ на повторении. Только он меняет ступень. */
export function repeatAnswer(m: Mark, ok: boolean, day: string): Mark {
  if (m.known) return ok ? { ...onStep(m, TOP_STEP, day), known: 0 } : { ...EMPTY_MARK }
  return onStep(m, ok ? Math.min(m.step + 1, TOP_STEP) : Math.max(m.step - 2, 1), day)
}

/** Слово показали в «Знакомстве». */
export const met = (m: Mark, now: number): Mark => ({ ...m, startedAt: m.startedAt ?? now })

/** Первый урок закончен. */
export const learned = (m: Mark, day: string, now: number): Mark => onStep(met(m, now), 1, day)

export const alreadyKnown = (m: Mark, day: string, now: number): Mark => ({
  ...met(m, now), step: 0, known: 1, due: addDays(day, KNOWN_DAYS),
})

/** Счётчики трудных слов. Вызывать не больше одного раза на ошибку и на верный ответ за занятие. */
export function count(m: Mark, ok: boolean): Mark {
  if (!ok) return { ...m, errors: m.errors + 1, streak: 0 }
  const streak = m.streak + 1
  return isHard(m) && streak >= EASY_AFTER ? { ...m, errors: 0, streak: 0 } : { ...m, streak }
}

export const isHard = (m: Mark) => m.errors >= HARD_AFTER

/** Новое слово: ещё не выучено в первом уроке и не отмечено «Уже знаю». */
export const isFresh = (m: Mark) => m.step === 0 && m.known === 0

export const isDue = (m: Mark, day: string) => m.due !== null && m.due <= day

/** Просрочка относительно своего срока: опоздать на 2 дня из 1 хуже, чем на 10 из 180. */
export const lateness = (m: Mark, day: string) =>
  m.due === null ? -1 : daysBetween(m.due, day) / (m.known ? KNOWN_DAYS : INTERVALS[m.step] || 1)

export const repeatExercise = (m: Mark): 'gap' | 'write' => (m.known || m.step >= 4 ? 'write' : 'gap')

// ---------- Рост слова ----------

/** 🌱 ступень 1, 🌿 ступени 2–4, 🌳 с пятой. */
export type Stage = 'sprout' | 'herb' | 'tree'

/** null: слово ещё не выучено в первом уроке. */
export const stageOf = (m: { step: number }): Stage | null => (m.step === 0 ? null : m.step === 1 ? 'sprout' : m.step <= 4 ? 'herb' : 'tree')

export interface Growth {
  from: Stage | null
  to: Stage
  /** Слово дошло до последней ступени. */
  learned: boolean
}

/** Вырастет ли слово от верного ответа на повторении. */
export function growth(m: Mark, day: string): Growth | null {
  const next = repeatAnswer(m, true, day)
  const from = stageOf(m)
  const to = stageOf(next)!
  const learned = next.step === TOP_STEP && m.step !== TOP_STEP
  return from !== to || learned ? { from, to, learned } : null
}

// ---------- План дня ----------

const REPEATS_PER_NEW = 8

export interface Load {
  /** Сколько слов ждут повторения сейчас во всех колодах. */
  due: number
  repeatedToday: number
  learnedToday: number
  newPerDay: number
  /** «Ещё 5 слов» за сегодня. */
  extra: number
}

/** Сколько повторять и сколько давать новых сегодня. */
export function planDay(l: Load): { repeats: number; fresh: number; overload: boolean } {
  const limit = l.newPerDay * REPEATS_PER_NEW
  const overload = l.due + l.repeatedToday > limit
  return {
    repeats: Math.min(l.due, Math.max(0, limit - l.repeatedToday)),
    fresh: overload ? 0 : Math.max(0, l.newPerDay + l.extra - l.learnedToday),
    overload,
  }
}
