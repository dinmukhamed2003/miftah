import { cleanText } from './arabic.ts'

/** Какие колонки Excel понимает приложение. */
export const FIELDS = [
  { key: 'folder', title: 'Папка', names: ['папка'] },
  { key: 'deck', title: 'Колода', names: ['колода'] },
  { key: 'ar', title: 'Слово', names: ['слово', 'арабский', 'слово по арабски'] },
  { key: 'ru', title: 'Перевод', names: ['перевод', 'перевод слова', 'русский'] },
  { key: 'example', title: 'Пример', names: ['пример', 'предложение'] },
  { key: 'exampleRu', title: 'Перевод примера', names: ['перевод примера', 'перевод предложения'] },
  { key: 'type', title: 'Тип', names: ['тип', 'часть речи'] },
  { key: 'plural', title: 'Мн. число', names: ['мн число', 'множественное число', 'мн ч'] },
  { key: 'present', title: 'Настоящее время', names: ['настоящее время', 'наст время'] },
  { key: 'masdar', title: 'Масдар', names: ['масдар'] },
] as const

export type Field = (typeof FIELDS)[number]['key']
export type WordType = 'ism' | 'fil' | 'harf'
export type Mapping = (Field | null)[]
export type Cell = string | number | boolean | Date | null | undefined

export const cellText = (c: Cell): string => {
  if (c === null || c === undefined) return ''
  if (c instanceof Date) return c.toLocaleDateString('ru')
  return cleanText(String(c))
}

const headerKey = (s: string) =>
  s.toLocaleLowerCase('ru').replace(/ё/g, 'е').replace(/[.*:()«»"_-]/g, ' ').replace(/\s+/g, ' ').trim()

export function guessField(header: string): Field | null {
  const key = headerKey(header)
  return FIELDS.find((f) => (f.names as readonly string[]).includes(key))?.key ?? null
}

export interface Columns {
  /** Первая строка это заголовки. */
  hasHeader: boolean
  mapping: Mapping
  /** Названия непонятных колонок, где есть данные. */
  unknown: number[]
}

export function detectColumns(rows: Cell[][]): Columns {
  const width = Math.max(0, ...rows.slice(0, 200).map((r) => r.length))
  const first = Array.from({ length: width }, (_, i) => cellText(rows[0]?.[i]))
  const used = new Set<Field>()
  const mapping: Mapping = first.map((h) => {
    const f = guessField(h)
    if (!f || used.has(f)) return null
    used.add(f)
    return f
  })
  const hasHeader = used.size > 0
  const body = hasHeader ? rows.slice(1) : rows
  const unknown = mapping.flatMap((f, i) => (!f && body.some((r) => cellText(r[i]) !== '') ? [i] : []))
  return { hasHeader, mapping, unknown }
}

export function parseType(text: string): WordType | null {
  const t = text.toLocaleLowerCase('ru').replace(/['’ʼ`ъ\s]/g, '')
  if (/^(исм|имя|существительное|прилагательное|اسم)$/.test(t)) return 'ism'
  if (/^(филь|глагол|فعل)$/.test(t)) return 'fil'
  if (/^(харф|частица|предлог|حرف)$/.test(t)) return 'harf'
  return null
}
