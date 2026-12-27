import { addDays, daysBetween } from './day.ts'
import { isFresh, isHard, type Mark } from './ladder.ts'
import { byName, plural, wordsCount } from './names.ts'
import { makePlan, type Extra } from './plan.ts'

/** Когда напоминать. Дни недели: 1 понедельник, 7 воскресенье. */
export interface ReminderTimes {
  morning: string
  evening: string
  days: number[]
}
export const USUAL_TIMES: ReminderTimes = { morning: '07:00', evening: '20:00', days: [1, 2, 3, 4, 5, 6, 7] }

export type ReminderKind = 'morning' | 'evening'

export interface Reminder {
  body: string
  /** Что открыть по нажатию. */
  path: string
}

/** Экран «короткий урок или обычный». */
export const RETURN_PATH = 'vernemsya'
/** Сколько слов в коротком уроке после перерыва. */
export const SHORT_LESSON = 5
const LONG_BREAK = 3
const VERY_LONG_BREAK = 7

interface FactWord extends Mark {
  deckId: string
  part: number | null
}

/** Что сервер знает о человеке. Собирает функция reminder_facts в базе, отложенных слов здесь уже нет. */
export interface Facts {
  settings: { newPerDay?: number; extra?: Extra; current?: { kind: 'folder' | 'deck' | 'part'; id: string; part?: number } | null; folderOrder?: string; reminders?: Partial<ReminderTimes> }
  folders: { id: string; name: string }[]
  decks: { id: string; name: string; folderId: string | null }[]
  words: FactWord[]
  /** Ответы этого дня. */
  answers: { wordId: string; kind: string; ok: 0 | 1 }[]
  /** Последний день, когда человек занимался. */
  last: string | null
  /** Засчитан ли этот день. */
  state: string | null
}

const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay() || 7

/** Сколько дней подряд пропущено до сегодня. Дни, на которые человек не просил напоминаний, не в счёт. */
export function missedDays(last: string, day: string, days: readonly number[]): number {
  let n = 0
  for (let d = addDays(day, -1); d > last && n < VERY_LONG_BREAK; d = addDays(d, -1)) if (days.includes(weekday(d))) n++
  return n
}

/** Откуда пойдут новые слова: то же правило, что у кнопки «УЧИТЬ», см. currentGoal в study.ts. */
function source(f: Facts): { name: string; words: FactWord[] } | null {
  const inDeck = (id: string) => f.words.filter((w) => w.deckId === id)
  const decks = byName(f.decks).filter((d) => inDeck(d.id).length > 0)
  const t = f.settings.current
  if (t?.kind === 'folder') {
    const folder = f.folders.find((x) => x.id === t.id)
    const own = decks.filter((d) => d.folderId === t.id)
    const now = own.find((d) => inDeck(d.id).some((w) => w.startedAt === null)) ?? own[0]
    if (folder && now) return { name: f.settings.folderOrder === 'mix' ? folder.name : now.name, words: own.flatMap((d) => inDeck(d.id)) }
  }
  const deck = (t && t.kind !== 'folder' && decks.find((d) => d.id === t.id)) || decks[0]
  if (!deck) return null
  const words = inDeck(deck.id)
  const part = t?.kind === 'part' && t.id === deck.id ? words.filter((w) => (w.part ?? 1) === t.part) : []
  return { name: deck.name, words: part.some((w) => w.startedAt === null) ? part : words }
}

const short = (name: string) => (name.length > 40 ? `${name.slice(0, 39).trimEnd()}…` : name)

/** Новое слово проходит несколько упражнений, на повторение уходит одно. */
function minutes(fresh: number, repeats: number): string {
  const n = Math.max(1, Math.round((fresh * 50 + repeats * 15) / 60))
  if (n === 1) return 'это одна минута'
  const about = n > 10 ? Math.round(n / 5) * 5 : n
  return `это ${plural(about, 'минута', 'минуты', 'минут').split(' ')[1]} ${about}`
}

/**
 * Что написать. null: напоминать не о чем.
 * sent: день, когда этому телефону последний раз что-то отправили. since: когда включили напоминания.
 */
export function reminderFor(kind: ReminderKind, day: string, f: Facts, sent: string | null, since: string): Reminder | null {
  const s = f.settings
  const plan = makePlan(day, { newPerDay: s.newPerDay ?? 10, extra: s.extra ?? null }, f.words.map((w, i) => ({ ...w, id: String(i) })), f.answers)
  if (f.words.length === 0 || plan.done) return null
  // День уже засчитан, а «Ещё 5 слов» это по желанию
  if (kind === 'evening' && f.state === 'done') return null

  const missed = missedDays(f.last ?? since, day, s.reminders?.days ?? USUAL_TIMES.days)
  if (missed >= VERY_LONG_BREAK && (kind === 'evening' || (sent !== null && daysBetween(sent, day) < 3))) return null
  if (kind === 'morning' && missed >= LONG_BREAK) return { body: `Давайте вернёмся с ${SHORT_LESSON} слов`, path: RETURN_PATH }

  const from = source(f)
  const begun = f.words.filter((w) => isFresh(w) && w.startedAt !== null).length
  const waiting = from?.words.filter((w) => isFresh(w) && w.startedAt === null).length ?? 0
  const fresh = Math.min(plan.fresh, begun + waiting)
  const left = plan.repeats + fresh
  if (left === 0) return { body: 'Выбранная колода закончилась. Выберите следующую.', path: 'kolody' }

  if (kind === 'evening') {
    const did = plan.learnedToday + plan.repeatedToday
    return { body: `Осталось ${wordsCount(left)}${did > 0 ? ` из ${left + did}` : ''}, ${minutes(fresh, plan.repeats)}`, path: 'urok' }
  }
  const news = fresh > 0 ? plural(fresh, 'новое слово', 'новых слова', 'новых слов') + (from && waiting > 0 ? ` из «${short(from.name)}»` : '') : ''
  const again = plan.repeats === 0 ? '' : news ? `${plan.repeats} на повторение` : `${wordsCount(plan.repeats)} на повторение`
  const hard = f.words.filter(isHard).length
  return { body: `Сегодня: ${[news, again].filter(Boolean).join(' и ')}${hard > 0 ? `. Трудных: ${hard}` : ''}`, path: 'urok' }
}
