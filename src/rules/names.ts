const collator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' })

/** Порядок по числам: 1/2 раньше 1/10. */
export const compareNames = (a: string, b: string) => collator.compare(a, b)

export const byName = <T extends { name: string }>(list: T[]): T[] =>
  [...list].sort((a, b) => compareNames(a.name, b.name))

/** «1 слово, 2 слова, 5 слов». */
export function plural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(n) % 100
  const b = a % 10
  const form = a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many
  return `${n} ${form}`
}

export const wordsCount = (n: number) => plural(n, 'слово', 'слова', 'слов')
