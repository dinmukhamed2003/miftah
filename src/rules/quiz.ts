import { bareKey, cleanText, ruKey, softKey } from './arabic.ts'
import { PARTICLES, tokenize } from './place.ts'

/** Варианты ответов, пары и проверка письма. */

export interface QuizWord {
  id: string
  deckId: string
  type: string | null
  ar: string
  ru: string
}

export type Random = () => number

export function shuffled<T>(list: readonly T[], rnd: Random = Math.random): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}

/** «(1) дом, жилище» → «дом» и «жилище». */
export function meanings(ru: string): string[] {
  const list = ruKey(ru).replace(/\([^)]*\)/g, ' ').split(/[,;/]/).map((s) => s.replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, ' ').trim()).filter(Boolean)
  return list.length > 0 ? list : [ruKey(ru)]
}

/** Одинаковый перевод или одинаковое написание: рядом такие слова ставить нельзя, верных ответов стало бы два. */
export function confusable(a: QuizWord, b: QuizWord): boolean {
  if (a.id === b.id || bareKey(a.ar) === bareKey(b.ar)) return true
  const other = new Set(meanings(b.ru))
  return meanings(a.ru).some((m) => other.has(m))
}

/** Верное слово и три неверных, вперемешку. null: подходящих слов мало. */
export function pickOptions<W extends QuizWord>(word: W, all: readonly W[], rnd: Random = Math.random): W[] | null {
  const rank = (w: W) => (w.type === word.type ? 0 : 2) + (w.deckId === word.deckId ? 0 : 1)
  const chosen: W[] = [word]
  for (const w of shuffled(all, rnd).sort((a, b) => rank(a) - rank(b))) {
    if (chosen.some((c) => confusable(c, w))) continue
    chosen.push(w)
    if (chosen.length === 4) return shuffled(chosen, rnd)
  }
  return null
}

/** Группы до 5 пар без одинаковых переводов. Слово, оставшееся без пары, пропускается. */
export function pairGroups(words: readonly QuizWord[], rnd: Random = Math.random): string[][] {
  const count = Math.ceil(words.length / 5)
  const groups: QuizWord[][] = Array.from({ length: count }, () => [])
  for (const w of shuffled(words, rnd)) {
    const fits = groups.filter((g) => g.length < 5 && !g.some((x) => confusable(x, w)))
    const smallest = fits.sort((a, b) => a.length - b.length)[0]
    if (smallest) smallest.push(w)
    else groups.push([w])
  }
  return groups.filter((g) => g.length > 1).map((g) => g.map((w) => w.id))
}

export type Exercise = 'card' | 'choice' | 'gap' | 'write'

/** Нет места в примере: вместо «Пропуска» выбор из 4. Нет трёх неверных вариантов: карточка. */
export function realExercise(t: Exercise, canGap: boolean, hasOptions: boolean): Exercise {
  const wanted = t === 'gap' && !canGap ? 'choice' : t
  return (wanted === 'gap' || wanted === 'choice') && !hasOptions ? 'card' : wanted
}

// ---------- Письмо ----------

/**
 * Как можно написать слово: «قَارُورَةٌ / قَوَارِيرُ ; زُجَاجَةٌ» это قَارُورَةٌ или زُجَاجَةٌ. После «/» идёт мн. число.
 * «وَصَلَ (и) وُصُولُ»: достаточно глагола до скобки, но и всё вместе верно.
 */
export function spellings(ar: string): string[] {
  const list = ar
    .replace(/\([^)]*\)?/g, '|')
    .split(/[;,؛،]/)
    .flatMap((s) => {
      const main = s.split('/')[0]!
      return [main.split('|')[0]!, main]
    })
    .map((s) => cleanText(s.replace(/[^\u0600-\u06FF\s]/g, ' ')))
    .filter((s) => bareKey(s) !== '' && !PARTICLES.has(softKey(s)))
  return list.length > 0 ? [...new Set(list)] : [cleanText(ar)]
}

/** «اِشْتَكَى مِن» → «اِشْتَكَى»: предлог рядом с глаголом можно не писать. */
const core = (s: string) => tokenize(s).filter((t) => !PARTICLES.has(softKey(t))).join(' ') || s

/** Без пометок в скобках и знаков: остаются только арабские слова. */
const wordsOnly = (s: string) => cleanText(s.replace(/\([^)]*\)?|[^\u0600-\u06FF\s]|[؛،؟]/g, ' '))

/**
 * На карточке может стоять «نَقْصٌ / نَقَائِصُ ; عَيْبٌ». Верно и всё подряд, и слово вместе с множественным числом,
 * и оба слова без него. Начинать с того, что стоит после «/», нельзя: это не само слово.
 */
function together(ar: string): string[] {
  const bits = ar.replace(/\([^)]*\)?/g, ' ').split(/([;,؛،/])/)
  const out = [bits.filter((_, i) => i % 2 === 0 && bits[i - 1] !== '/').join(' ')]
  for (let i = 0; i < bits.length; i += 2) {
    if (bits[i - 1] !== '/') for (let j = i + 2; j < bits.length; j += 2) out.push(bits.slice(i, j + 1).join(' '))
  }
  return out.map(wordsOnly).filter((s) => s.includes(' '))
}

const accepted = (ar: string) => [...spellings(ar), ...together(ar)]

const fits = (typed: string, ar: string) => accepted(ar).some((s) => softKey(s) === typed || softKey(core(s)) === typed)

/** exact: верно; soft: верно, но надо показать правильное написание; other: другое слово с тем же переводом. */
export type Verdict = 'exact' | 'soft' | 'other' | 'wrong'

export function checkWriting(typed: string, word: QuizWord, all: readonly QuizWord[]): Verdict {
  const said = wordsOnly(typed)
  if (accepted(word.ar).some((s) => bareKey(s) === bareKey(said))) return 'exact'
  const key = softKey(said)
  if (fits(key, word.ar)) return 'soft'
  const mine = new Set(meanings(word.ru))
  return all.some((w) => w.id !== word.id && meanings(w.ru).some((m) => mine.has(m)) && fits(key, w.ar)) ? 'other' : 'wrong'
}
