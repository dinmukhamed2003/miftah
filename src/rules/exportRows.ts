import { FIELDS, type WordType } from './columns.ts'
import { byName } from './names.ts'

const TYPE_NAMES: Record<WordType, string> = { ism: 'исм', fil: "фи'ль", harf: 'харф' }

interface ExportWord {
  deckId: string
  order: number
  ar: string
  ru: string
  type: WordType | null
  plural: string
  present: string
  masdar: string
  example: string
  exampleRu: string
}

/** Все слова в том виде, в котором приложение умеет их загружать: первая строка это названия колонок. */
export function exportRows(folders: { id: string; name: string }[], decks: { id: string; name: string; folderId: string | null }[], words: ExportWord[]): string[][] {
  const folderName = new Map(folders.map((f) => [f.id, f.name]))
  const inDeck = new Map<string, ExportWord[]>()
  for (const w of words) inDeck.set(w.deckId, [...(inDeck.get(w.deckId) ?? []), w])
  // Сначала папки по порядку, потом колоды без папки
  const places = [...byName(folders).map((f) => f.id), null]
  const rows = places.flatMap((place) =>
    byName(decks.filter((d) => (folderName.has(d.folderId ?? '') ? d.folderId : null) === place)).flatMap((d) =>
      (inDeck.get(d.id) ?? [])
        .sort((a, b) => a.order - b.order)
        .map((w) => {
          const cells = { ...w, folder: place ? folderName.get(place)! : '', deck: d.name, type: w.type ? TYPE_NAMES[w.type] : '' }
          return FIELDS.map((f) => cells[f.key])
        }),
    ),
  )
  return [FIELDS.map((f) => f.title), ...rows]
}
