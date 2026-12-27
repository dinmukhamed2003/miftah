/** Правила работы с арабским текстом. Чистые функции, без интерфейса. */

const MARK_RANGES = '\\u0610-\\u061A\\u064B-\\u065F\\u0670\\u06D6-\\u06DC\\u06DF-\\u06E8\\u06EA-\\u06ED'
const INVISIBLE = '\\u200B-\\u200F\\u202A-\\u202E\\u2066-\\u2069\\uFEFF\\u00AD'

const RE_STRIP = new RegExp(`[${MARK_RANGES}${INVISIBLE}\\u0640]`, 'g')
const RE_INVISIBLE = new RegExp(`[${INVISIBLE}]`, 'g')
const RE_MARK = new RegExp(`[${MARK_RANGES}]`)
const RE_LETTER = /[\u0621-\u063F\u0641-\u064A\u066E-\u066F\u0671-\u06D3]/
const RE_ARABIC = /[\u0600-\u06FF]/

export const hasArabic = (s: string) => RE_ARABIC.test(s)

/** «заботиться (к чему بـ)» → русский, арабский, русский… На нечётных местах арабские куски. */
export const splitArabic = (s: string): string[] => s.split(/([\u0600-\u06FF]+(?:\s+[\u0600-\u06FF]+)*)/)

/** Убирает лишние пробелы и невидимые знаки. Харакаты не трогает. */
export const cleanText = (s: string) => s.replace(RE_INVISIBLE, '').replace(/\s+/g, ' ').trim()

/** Слово без харакатов и без удлинения: для поиска повторов. */
export const bareKey = (s: string) =>
  s.normalize('NFKC').replace(RE_STRIP, '').replace(/\s+/g, ' ').trim()

/** Ещё мягче: أ إ آ = ا, ة = ه, ى = ي. Для поиска и сравнения форм. */
export const softKey = (s: string) =>
  bareKey(s).replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')

/** Одинаковы ли слова вместе с харакатами (порядок знаков на букве не важен). */
export const sameWithHarakat = (a: string, b: string) =>
  cleanText(a).normalize('NFC') === cleanText(b).normalize('NFC')

/** Русский текст для поиска: без регистра, ё = е. */
export const ruKey = (s: string) => s.toLocaleLowerCase('ru').replace(/ё/g, 'е').replace(/\s+/g, ' ').trim()

// ---------- Панель харакатов ----------

export const HARAKAT = {
  fatha: '\u064E',
  kasra: '\u0650',
  damma: '\u064F',
  sukun: '\u0652',
  shadda: '\u0651',
  fathatan: '\u064B',
  kasratan: '\u064D',
  dammatan: '\u064C',
} as const

export type Harakah = keyof typeof HARAKAT

const VOWELS = new Set<string>(['\u064E', '\u0650', '\u064F', '\u0652', '\u064B', '\u064D', '\u064C'])
const SHADDA = HARAKAT.shadda
const SUKUN = HARAKAT.sukun

/**
 * Ставит харакат на букву перед курсором.
 * Новый харакат заменяет старый, шадда может стоять вместе с другим (кроме сукуна).
 * Если перед курсором нет арабской буквы, текст не меняется.
 */
export function applyHarakah(text: string, caret: number, name: Harakah): { text: string; caret: number } {
  let base = caret - 1
  while (base >= 0 && RE_MARK.test(text[base]!)) base--
  if (base < 0 || !RE_LETTER.test(text[base]!)) return { text, caret }

  let end = base + 1
  while (end < text.length && RE_MARK.test(text[end]!)) end++

  const marks = [...text.slice(base + 1, end)]
  const other = marks.filter((m) => m !== SHADDA && !VOWELS.has(m)).join('')
  let shadda = marks.includes(SHADDA)
  let vowel = marks.find((m) => VOWELS.has(m)) ?? ''

  if (name === 'shadda') {
    shadda = true
    if (vowel === SUKUN) vowel = ''
  } else {
    vowel = HARAKAT[name]
    if (name === 'sukun') shadda = false
  }

  const cluster = (shadda ? SHADDA : '') + vowel + other
  return {
    text: text.slice(0, base + 1) + cluster + text.slice(end),
    caret: base + 1 + cluster.length,
  }
}
