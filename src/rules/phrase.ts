import { hasArabic } from './arabic.ts'
import { tokenize } from './place.ts'
import { shuffled, type Random } from './quiz.ts'

/** «Переведи предложение»: русский перевод примера, а снизу перемешанные арабские слова. */

const EDGE = '[^\\u0621-\\u065F\\u066E-\\u06D3\\u06D5-\\u06DC]+'
const RE_EDGE = new RegExp(`^${EDGE}|${EDGE}$`, 'g')

/** Слова примера без знаков препинания: точка в конце подсказала бы последнее слово. */
export const phraseWords = (example: string): string[] =>
  tokenize(example)
    .map((t) => t.replace(RE_EDGE, ''))
    .filter(hasArabic)

const MIN_WORDS = 3
export const canBuild = (w: { example: string; exampleRu: string }) => w.exampleRu !== '' && phraseWords(w.example).length >= MIN_WORDS

export const sameOrder = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((t, i) => t === b[i])

/** Вперемешку, но не в готовом порядке. */
export function scrambled(words: readonly string[], rnd: Random = Math.random): string[] {
  for (let i = 0; i < 20; i++) {
    const out = shuffled(words, rnd)
    if (!sameOrder(out, words)) return out
  }
  return [...words]
}
