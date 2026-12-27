import type { Extra } from '../rules/plan.ts'
import { USUAL_TIMES, type ReminderTimes } from '../rules/reminders.ts'
import { db } from './schema.ts'

export type Theme = 'auto' | 'light' | 'dark'
export type ArabicSize = 'normal' | 'large' | 'huge'
export type Direction = 'ar-ru' | 'ru-ar'

/** Что выбрано последним: папка, колода или часть. */
export type Target =
  | { kind: 'folder'; id: string }
  | { kind: 'deck'; id: string }
  | { kind: 'part'; id: string; part: number }

export interface Settings {
  newPerDay: number
  folderOrder: 'row' | 'mix'
  direction: Direction
  theme: Theme
  arabicSize: ArabicSize
  current: Target | null
  lastDeckId: string | null
  /** «Ещё 5 слов»: сколько новых добавлено сверх нормы в этот день. */
  extra: Extra
  /** Личный рекорд спринта в каждом направлении. */
  records: Record<Direction, number>
  /** Время и дни напоминаний. Включены ли они, каждый телефон решает сам, см. server/reminders.ts. */
  reminders: ReminderTimes
  welcomed: boolean
  seeded: boolean
  firstUseAt: number
  lastBackupAt: number | null
  backupAskedAt: number | null
}

export const DEFAULTS: Settings = {
  newPerDay: 10,
  folderOrder: 'row',
  direction: 'ar-ru',
  theme: 'auto',
  arabicSize: 'normal',
  current: null,
  lastDeckId: null,
  extra: null,
  records: { 'ar-ru': 0, 'ru-ar': 0 },
  reminders: USUAL_TIMES,
  welcomed: false,
  seeded: false,
  firstUseAt: 0,
  lastBackupAt: null,
  backupAskedAt: null,
}

export async function loadSettings(): Promise<Settings> {
  const rows = await db.settings.toArray()
  return { ...DEFAULTS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) }
}

export async function saveSetting<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void> {
  await db.settings.put({ key, value, updatedAt: Date.now() })
}
