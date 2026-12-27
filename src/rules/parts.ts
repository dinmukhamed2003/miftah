/** Деление колоды на части. */

export interface PartWord {
  id: string
  /** Номер части, если уже назначен. */
  part: number | null
  /** Слово уже начали учить. */
  started: boolean
}

/**
 * Возвращает номер части для каждого слова (слова даны по порядку в колоде).
 * Части, где начато хотя бы одно слово, остаются как есть. Остальные делятся заново.
 */
export function splitIntoParts(words: PartWord[], size: number): Map<string, number> {
  const startedParts = new Set(words.filter((w) => w.started && w.part !== null).map((w) => w.part!))
  const groups: string[][] = []
  const kept = new Map<number, string[]>()
  let run: string[] = []

  const flush = () => {
    for (let i = 0; i < run.length; i += size) groups.push(run.slice(i, i + size))
    run = []
  }

  for (const w of words) {
    if (w.part !== null && startedParts.has(w.part)) {
      const existing = kept.get(w.part)
      if (existing) {
        existing.push(w.id)
      } else {
        flush()
        const group = [w.id]
        kept.set(w.part, group)
        groups.push(group)
      }
    } else {
      run.push(w.id)
    }
  }
  flush()

  const result = new Map<string, number>()
  groups.forEach((g, i) => g.forEach((id) => result.set(id, i + 1)))
  return result
}

export type PartState = 'done' | 'now' | 'new'

export interface PartInfo {
  number: number
  total: number
  started: number
  state: PartState
}

export function describeParts(words: PartWord[]): PartInfo[] {
  const map = new Map<number, PartInfo>()
  for (const w of words) {
    const n = w.part ?? 1
    const info = map.get(n) ?? { number: n, total: 0, started: 0, state: 'new' as PartState }
    info.total++
    if (w.started) info.started++
    map.set(n, info)
  }
  const list = [...map.values()].sort((a, b) => a.number - b.number)
  for (const p of list) p.state = p.started === p.total ? 'done' : p.started > 0 ? 'now' : 'new'
  return list
}
