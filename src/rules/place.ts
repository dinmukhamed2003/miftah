import { bareKey, softKey } from './arabic.ts'

/**
 * Место слова в примере.
 * Предложение делится на слова по пробелам, место это номер слова (с нуля).
 */

export interface WordForms {
  ar: string
  plural?: string
  present?: string
  masdar?: string
}

export const tokenize = (example: string): string[] => example.trim().split(/\s+/).filter(Boolean)

const PUNCT = /[.,!?;:«»"'()[\]{}…\-–—/\\\u060C\u061B\u061F\u066A-\u066D\u06D4\d]/g
const tokenKey = (t: string) => softKey(t.replace(PUNCT, ''))

/** Предлоги, которые часто пишут рядом с глаголом: «اِشْتَكَى مِن». Сами по себе они не ищутся. */
export const PARTICLES = new Set(
  ['في', 'من', 'على', 'عن', 'إلى', 'الى', 'ب', 'ل', 'مع', 'ك', 'بـ', 'لـ', 'و', 'أن', 'أو'].map(softKey),
)

const PRONOUNS = ['ه', 'ها', 'هما', 'هم', 'هن', 'ك', 'كما', 'كم', 'كن', 'ي', 'نا', 'ني']
const ENDINGS = new Set([
  '', 'ا', 'ت', 'تا', 'تم', 'تما', 'تن', 'وا', 'ون', 'ين', 'ان', 'ات', 'ن', 'اتي',
  ...PRONOUNS,
  ...PRONOUNS.map((p) => 'ت' + p),
  ...PRONOUNS.map((p) => 'ات' + p),
])
const TA_ENDINGS = new Set(['ه', 'تان', 'تين', 'ات', ...PRONOUNS.map((p) => 'ت' + p), ...PRONOUNS.map((p) => 'ات' + p)])
const YA_ENDINGS = new Set(['', 'ي', 'ا', 'ت', 'وا', 'يا', 'يت', 'ينا', 'يه', 'ين', 'ان', ...PRONOUNS.map((p) => 'ا' + p), ...PRONOUNS.map((p) => 'ي' + p)])

/** Варианты слова предложения без слитных و ف ب ك ل и артикля. */
function bodies(t: string): string[] {
  const out = new Set<string>([t])
  const cut = (s: string, n: number) => {
    if (s.length - n >= 2) out.add(s.slice(n))
  }
  for (const s of [...out]) if (/^[وف]/.test(s)) cut(s, 1)
  for (const s of [...out]) if (/^[بكل]/.test(s)) cut(s, 1)
  for (const s of [...out]) {
    if (s.startsWith('ال')) cut(s, 2)
    if (s.startsWith('لل')) cut(s, 2)
    // «لِلَّهْوِ»: артикль сливается с ل, вторая ل может быть буквой самого слова
    if (s.startsWith('لل')) cut(s, 1)
  }
  return [...out]
}

function matches(token: string, base: string): boolean {
  if (base.length < 2) return token === base
  for (const body of bodies(token)) {
    if (body === base) return true
    if (base.endsWith('ه')) {
      const stem = base.slice(0, -1)
      if (body.startsWith(stem) && TA_ENDINGS.has(body.slice(stem.length))) return true
    }
    if (base.endsWith('ي')) {
      const stem = base.slice(0, -1)
      if (stem.length >= 2 && body.startsWith(stem) && YA_ENDINGS.has(body.slice(stem.length))) return true
    }
    if (body.startsWith(base) && ENDINGS.has(body.slice(base.length))) return true
  }
  return false
}

/** Слова, по которым ищем: без предлогов рядом с глаголом. */
function baseTokens(form: string): string[] {
  const all = tokenize(form).map(tokenKey).filter(Boolean)
  const core = all.filter((t) => !PARTICLES.has(t))
  return core.length > 0 ? core : all
}

/** Номера слов предложения, которые подходят. Пустой список: не нашлось. */
export function findPlaces(example: string, word: WordForms): number[] {
  const tokens = tokenize(example).map(tokenKey)
  if (tokens.length === 0) return []
  // Сначала само слово, и только если его нет, остальные формы.
  for (const form of [word.ar, word.plural, word.present, word.masdar]) {
    if (!form || !bareKey(form)) continue
    const bases = baseTokens(form)
    const base = bases[0]
    if (!base) continue
    const exact = tokens.flatMap((t, i) => (bodies(t).includes(base) ? [i] : []))
    const found = exact.length > 0 ? exact : tokens.flatMap((t, i) => (matches(t, base) ? [i] : []))
    if (found.length > 0) return found
  }
  return []
}

/** Ровно одно подходящее место, иначе null: тогда просим нажать на слово. */
export function autoPlace(example: string, word: WordForms): number | null {
  const found = findPlaces(example, word)
  return found.length === 1 ? found[0]! : null
}
