/** Учебный день начинается в 3:00 по часам телефона. День это строка ГГГГ-ММ-ДД. */

const NEW_DAY_HOUR = 3

const pad = (n: number) => String(n).padStart(2, '0')

export function dayOf(now: Date): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getHours() < NEW_DAY_HOUR ? 1 : 0), 12)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export const today = () => dayOf(new Date())

/** Дни считаются по календарю, перевод часов и смена пояса на них не влияют. */
const toUtc = (day: string) => Date.parse(`${day}T00:00:00Z`)
const DAY = 86_400_000

export const addDays = (day: string, n: number) => new Date(toUtc(day) + n * DAY).toISOString().slice(0, 10)
export const daysBetween = (from: string, to: string) => Math.round((toUtc(to) - toUtc(from)) / DAY)

export const showDay = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString('ru', { day: 'numeric', month: 'long' })

// ---------- Дней подряд ----------

/** done: план дня выполнен. free: учить и повторять было нечего, цепочка не рвётся. */
export type DayState = 'done' | 'free'

/** Сегодняшний день ещё идёт: если план не выполнен, считаем по вчерашний. */
export function streak(days: ReadonlyMap<string, DayState>, now: string): number {
  let n = 0
  for (let d = days.has(now) ? now : addDays(now, -1); days.has(d); d = addDays(d, -1)) if (days.get(d) === 'done') n++
  return n
}

/** Дни после last, когда заниматься было нечем. Состояние слов с тех пор не менялось. */
export function freeDays(last: string, now: string, hasFresh: boolean, firstDue: string | null): string[] {
  const out: string[] = []
  if (hasFresh) return out
  for (let d = addDays(last, 1); d < now && (firstDue === null || firstDue > d); d = addDays(d, 1)) out.push(d)
  return out
}
