import { bareKey, hasArabic, sameWithHarakat, ruKey } from './arabic.ts'
import { cellText, parseType, type Cell, type Field, type Mapping, type WordType } from './columns.ts'

export interface ImportRow {
  /** Номер строки в файле, как в Excel. */
  line: number
  folder: string
  deck: string
  ar: string
  ru: string
  example: string
  exampleRu: string
  type: WordType | null
  plural: string
  present: string
  masdar: string
}

export interface KnownWord {
  id: string
  ar: string
  ru: string
  deckName: string
}

export type DuplicateChoice = 'add' | 'replace' | 'skip'

export interface Duplicate {
  row: ImportRow
  /** С чем совпало: слово в приложении или строка этого же файла выше. */
  with: { ar: string; ru: string; where: string }
  /** Совпало вместе с харакатами. */
  exact: boolean
  suggested: DuplicateChoice
}

export interface ImportPlan {
  ready: ImportRow[]
  duplicates: Duplicate[]
  errors: { line: number; text: string }[]
}

export function readRows(rows: Cell[][], mapping: Mapping, hasHeader: boolean): ImportRow[] {
  const at = (r: Cell[], f: Field) => {
    const i = mapping.indexOf(f)
    return i < 0 ? '' : cellText(r[i])
  }
  const out: ImportRow[] = []
  rows.forEach((r, i) => {
    if (hasHeader && i === 0) return
    if (r.every((c) => cellText(c) === '')) return
    out.push({
      line: i + 1,
      folder: at(r, 'folder'),
      deck: at(r, 'deck'),
      ar: at(r, 'ar'),
      ru: at(r, 'ru'),
      example: at(r, 'example'),
      exampleRu: at(r, 'exampleRu'),
      type: parseType(at(r, 'type')),
      plural: at(r, 'plural'),
      present: at(r, 'present'),
      masdar: at(r, 'masdar'),
    })
  })
  return out
}

export function planImport(rows: ImportRow[], known: KnownWord[]): ImportPlan {
  const plan: ImportPlan = { ready: [], duplicates: [], errors: [] }
  const seen = new Map<string, { ar: string; ru: string; where: string }[]>()
  const remember = (ar: string, ru: string, where: string) => {
    const key = bareKey(ar)
    const list = seen.get(key)
    if (list) list.push({ ar, ru, where })
    else seen.set(key, [{ ar, ru, where }])
  }
  for (const w of known) remember(w.ar, w.ru, w.deckName)

  for (const row of rows) {
    const problem = !row.ar && !row.ru
      ? 'нет слова и перевода'
      : !row.ar
        ? 'нет слова'
        : !row.ru
          ? 'нет перевода'
          : !hasArabic(row.ar)
            ? `в колонке «Слово» нет арабских букв: ${row.ar}`
            : null
    if (problem) {
      plan.errors.push({ line: row.line, text: problem })
      continue
    }
    const twins = seen.get(bareKey(row.ar))
    if (twins) {
      const twin = twins.find((t) => sameWithHarakat(t.ar, row.ar)) ?? twins[0]!
      const exact = sameWithHarakat(twin.ar, row.ar)
      const sameRu = ruKey(twin.ru) === ruKey(row.ru)
      plan.duplicates.push({ row, with: twin, exact, suggested: exact && sameRu ? 'skip' : 'add' })
    } else {
      plan.ready.push(row)
    }
    remember(row.ar, row.ru, `строка ${row.line} этого файла`)
  }
  return plan
}
