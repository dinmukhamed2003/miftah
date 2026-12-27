import { toast } from './components/dialogs.tsx'
import { allDecks, allFolders, allWords } from './db/store.ts'
import { fileDay, giveFile } from './files.ts'
import { FIELDS, type Field } from './rules/columns.ts'
import { exportRows } from './rules/exportRows.ts'

const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const ARABIC = new Set<Field>(['ar', 'example', 'plural', 'present', 'masdar'])
const WIDTHS: Partial<Record<Field, number>> = { example: 38, exampleRu: 38, ar: 22, ru: 28 }

/** «Скачать всё в Excel»: тот же вид, в котором приложение загружает слова. */
export async function saveExcel(): Promise<void> {
  try {
    const { default: writeExcelFile } = await import('write-excel-file/browser')
    const [head, ...rows] = exportRows(await allFolders(), await allDecks(), await allWords())
    const cells = [
      head!.map((value) => ({ value, type: String, fontWeight: 'bold' as const })),
      ...rows.map((r) => r.map((value, i) => (value ? { value, type: String, align: ARABIC.has(FIELDS[i]!.key) ? ('right' as const) : undefined } : null))),
    ]
    const blob = await writeExcelFile(cells, { sheet: 'Слова', columns: FIELDS.map((f) => ({ width: WIDTHS[f.key] ?? 18 })), stickyRowsCount: 1 }).toBlob()
    if (await giveFile(new File([blob], `miftah-slova-${fileDay()}.xlsx`, { type: MIME }), 'Файл готов')) toast('Файл сохранён')
  } catch (e) {
    console.error(e)
    toast('Не удалось собрать файл. Попробуйте ещё раз.')
  }
}
