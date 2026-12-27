/** Из какого ящика запись. Черновики занятий (runs) остаются только на телефоне. */
export const KINDS = ['folders', 'decks', 'words', 'pictures', 'progress', 'answers', 'days', 'sentences', 'settings'] as const
export type Kind = (typeof KINDS)[number]

export interface Version {
  /** Когда запись вернули из копии. Более поздняя жизнь важнее прежних правок и удалений. */
  life?: number | undefined
  updatedAt: number
  deleted: 0 | 1
}

/** День можно закрыть снова, картинку поставить заново. Остальное после удаления не возвращается. */
const REVIVES = new Set<Kind>(['days', 'pictures', 'settings'])

/** Нужно ли заменить старую запись новой. То же правило на сервере: private.on_record(). */
export function wins(kind: Kind, next: Version, old: Version): boolean {
  const [a, b] = [next.life ?? 0, old.life ?? 0]
  if (a !== b) return a > b
  if (!REVIVES.has(kind) && next.deleted !== old.deleted) return next.deleted === 1
  return next.updatedAt >= old.updatedAt
}
