import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { Icon } from '../components/Icon.tsx'
import { askNewDeck, NEW } from '../components/dialogs.tsx'
import { Ar, Link, Ru, Screen, Segments } from '../components/ui.tsx'
import { allDecks, allFolders, allWords, importWords, type ImportResult } from '../db/store.ts'
import { cellText, detectColumns, FIELDS, type Cell, type Columns, type Field, type Mapping } from '../rules/columns.ts'
import { planImport, readRows, type DuplicateChoice, type ImportRow } from '../rules/importPlan.ts'
import { plural, wordsCount } from '../rules/names.ts'
import { go } from '../router.ts'
import { DeckSelect } from './WordForm.tsx'

interface Source {
  name: string
  rows: Cell[][]
  columns: Columns
}

export function ExcelScreen() {
  const [source, setSource] = useState<Source | null>(null)
  const [mapping, setMapping] = useState<Mapping | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [error, setError] = useState('')

  const open = async (file: File | undefined) => {
    if (!file) return
    setError('')
    try {
      const { default: readXlsx } = await import('read-excel-file/browser')
      const sheets = await readXlsx(file)
      const rows = (sheets.find((s) => s.data.length > 0)?.data ?? []) as Cell[][]
      if (rows.length === 0) return setError('В файле нет ни одной строки.')
      const columns = detectColumns(rows)
      setSource({ name: file.name, rows, columns })
      const ready = columns.mapping.includes('ar') && columns.mapping.includes('ru') && columns.unknown.length === 0
      setMapping(ready ? columns.mapping : null)
    } catch (e) {
      console.error(e)
      setError('Файл не открывается. Нужен файл Excel с окончанием .xlsx.')
    }
  }

  if (result) return <Done result={result} />
  if (source && mapping) return <Preview source={source} mapping={mapping} onBack={() => { setSource(null); setMapping(null) }} onDone={setResult} />
  if (source) return <ColumnsStep source={source} onBack={() => setSource(null)} onDone={setMapping} />

  return (
    <Screen
      title="Загрузить из Excel"
      backTo="dobavit"
      foot={
        <label className="btn main">
          <Icon name="table" /> Выбрать файл
          <input
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            style={{ position: 'absolute', opacity: 0, width: 1, height: 1 }}
            onChange={(e) => {
              void open(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </label>
      }
    >
      {error && <p className="error" role="alert" style={{ marginBottom: 14 }}>{error}</p>}
      <p>Первая строка файла: названия колонок, в любом порядке. Обязательны только «Слово» и «Перевод».</p>
      <div className="sheet" style={{ marginTop: 16 }}>
        <table className="cols">
          <tbody>
            {FIELDS.map((f) => (
              <tr key={f.key}>
                <td>
                  <b>{f.title}</b>
                </td>
                <td>{ABOUT[f.key]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small" style={{ marginTop: 14 }}>
        Берётся первый лист файла. Картинки из Excel не загружаются.
      </p>
    </Screen>
  )
}

const ABOUT: Record<Field, string> = {
  folder: 'БЯ 2',
  deck: '1/16. Нет колонки: спросим, куда добавить',
  ar: 'обязательно',
  ru: 'обязательно',
  example: 'предложение на арабском',
  exampleRu: 'на русском',
  type: "исм, фи'ль или харф",
  plural: 'для исма',
  present: "для фи'ля",
  masdar: "для фи'ля",
}

/** Заголовки непонятны: человек сам показывает, где что. */
function ColumnsStep({ source, onBack, onDone }: { source: Source; onBack: () => void; onDone: (m: Mapping) => void }) {
  const [map, setMap] = useState<Mapping>(source.columns.mapping)
  const { hasHeader } = source.columns
  const body = hasHeader ? source.rows.slice(1) : source.rows
  const samples = (i: number) => body.map((r) => cellText(r[i])).filter(Boolean).slice(0, 2)
  const used = map.map((_, i) => i).filter((i) => samples(i).length > 0)
  const set = (i: number, f: Field | '') => setMap(map.map((old, j) => (j === i ? f || null : f && old === f ? null : old)))
  const ok = map.includes('ar') && map.includes('ru')
  return (
    <Screen title="Где что находится" backTo="excel" onBack={onBack} foot={<button className="btn main" disabled={!ok} onClick={() => onDone(map)}>Дальше</button>}>
      <p>Выберите, что лежит в каждой колонке. Лишние можно не загружать.</p>
      <div className="fields" style={{ marginTop: 18 }}>
        {used.map((i) => (
          <label className="field sheet" key={i}>
            <span>{(hasHeader && cellText(source.rows[0]?.[i])) || `Колонка ${i + 1}`}</span>
            <small>
              {samples(i).map((s, k) => (
                <bdi key={k} style={{ display: 'block' }}>{s}</bdi>
              ))}
            </small>
            <select className="input" value={map[i] ?? ''} onChange={(e) => set(i, e.target.value as Field | '')}>
              <option value="">Не загружать</option>
              {FIELDS.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.title}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {!ok && <p className="hint" style={{ marginTop: 14 }}>Нужно указать хотя бы «Слово» и «Перевод».</p>}
    </Screen>
  )
}

const CHOICES: { value: DuplicateChoice; label: string }[] = [
  { value: 'add', label: 'Добавить' },
  { value: 'replace', label: 'Заменить' },
  { value: 'skip', label: 'Пропустить' },
]

function Preview({ source, mapping, onBack, onDone }: { source: Source; mapping: Mapping; onBack: () => void; onDone: (r: ImportResult) => void }) {
  const app = useLiveQuery(async () => ({ words: await allWords(), decks: await allDecks(), folders: await allFolders() }))
  const rows = useMemo(() => readRows(source.rows, mapping, source.columns.hasHeader), [source, mapping])
  const plan = useMemo(() => {
    if (!app) return null
    const deckName = new Map(app.decks.map((d) => [d.id, d.name]))
    return planImport(rows, app.words.map((w) => ({ id: w.id, ar: w.ar, ru: w.ru, deckName: `колода «${deckName.get(w.deckId) ?? ''}»` })))
  }, [rows, app])
  const [choices, setChoices] = useState<Map<number, DuplicateChoice>>(new Map())
  const [deckId, setDeckId] = useState('')
  const [show, setShow] = useState<'words' | 'errors' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!app || !plan) return <Screen title="Проверка" backTo="excel" onBack={onBack}>{null}</Screen>

  const choiceOf = (line: number) => choices.get(line) ?? plan.duplicates.find((d) => d.row.line === line)!.suggested
  const setAll = (c: DuplicateChoice) => setChoices(new Map(plan.duplicates.map((d) => [d.row.line, c])))
  const byChoice = (c: DuplicateChoice) => plan.duplicates.filter((d) => choiceOf(d.row.line) === c).length
  const adding = plan.ready.length + byChoice('add')
  const replacing = byChoice('replace')
  const needsDeck = [...plan.ready, ...plan.duplicates.filter((d) => choiceOf(d.row.line) === 'add').map((d) => d.row)].some((r) => !r.deck)

  const save = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    const jobs = [
      ...plan.ready.map((row) => ({ row, choice: 'add' as const })),
      ...plan.duplicates.map((d) => ({ row: d.row, choice: choiceOf(d.row.line) })),
    ].sort((a, b) => a.row.line - b.row.line)
    try {
      onDone(await importWords(jobs, deckId || null))
    } catch (e) {
      console.error(e)
      setError('Не удалось сохранить слова. В приложении всё осталось как было.')
      setBusy(false)
    }
  }

  return (
    <Screen
      title="Проверка"
      backTo="excel"
      onBack={onBack}
      foot={
        <button className="btn main" disabled={busy || adding + replacing === 0 || (needsDeck && !deckId)} onClick={() => void save()}>
          {busy ? 'Сохраняю…' : adding > 0 ? `Добавить ${wordsCount(adding)}` : `Заменить ${wordsCount(replacing)}`}
        </button>
      }
    >
      {error && <p className="error" role="alert" style={{ marginBottom: 14 }}>{error}</p>}
      <p className="muted small" style={{ overflowWrap: 'anywhere' }}>{source.name}</p>
      <ul className="list" style={{ marginTop: 10 }}>
        <li>
          <button className="item plain" onClick={() => setShow(show === 'words' ? null : 'words')} aria-expanded={show === 'words'}>
            <span><b>Добавится: {adding}</b>{replacing > 0 && `, заменится: ${replacing}`}</span>
            <Icon name="down" className="go" />
          </button>
        </li>
        <li>
          <button className="item plain" onClick={() => setShow(show === 'errors' ? null : 'errors')} aria-expanded={show === 'errors'} disabled={plan.errors.length === 0}>
            <span>С ошибками, не загрузятся: {plan.errors.length}</span>
            {plan.errors.length > 0 && <Icon name="down" className="go" />}
          </button>
        </li>
        <li>
          <p className="item plain">Повторы: {plan.duplicates.length}</p>
        </li>
      </ul>

      {show === 'errors' && (
        <ul className="list" style={{ marginTop: 14 }}>
          {plan.errors.map((e) => (
            <li key={e.line} className="item plain">
              <span>Строка {e.line}: {e.text}</span>
            </li>
          ))}
        </ul>
      )}
      {show === 'words' && <RowList rows={plan.ready} />}

      {needsDeck && (
        <section className="block">
          <label className="field">
            <span>В какую колоду добавить</span>
            <small>{mapping.includes('deck') ? 'Для строк, где колода не указана.' : 'В файле нет колонки «Колода».'}</small>
            <DeckSelect
              decks={app.decks}
              folders={app.folders}
              value={deckId}
              onChange={(v) => (v === NEW ? void askNewDeck(app.folders).then((d) => d && setDeckId(d)) : setDeckId(v))}
            />
          </label>
        </section>
      )}

      {plan.duplicates.length > 0 && (
        <section className="block">
          <h2>Повторы</h2>
          <p style={{ marginBottom: 12 }}>Такие слова уже встречались. «Заменить» обновит перевод и пример, прогресс сохранится.</p>
          <div className="field" style={{ marginBottom: 12 }}>
            <span>Для всех сразу</span>
            <div className="seg">
              {CHOICES.map((c) => (
                <button key={c.value} type="button" onClick={() => setAll(c.value)}>
                  {c.label}
                </button>
              ))}
            </div>
          </div>
          <ul className="list">
            {plan.duplicates.map((d) => (
              <li key={d.row.line} className="dup">
                <div className="pair">
                  <span><Ru>{d.row.ru}</Ru></span>
                  <Ar className="ar-word">{d.row.ar}</Ar>
                  <span className="muted small">Уже есть: <Ru>{d.with.ru}</Ru> ({d.with.where})</span>
                  <Ar className="ar-word">{d.with.ar}</Ar>
                </div>
                <Segments label="Что сделать с повтором" value={choiceOf(d.row.line)} options={CHOICES} onChange={(c) => setChoices(new Map(choices).set(d.row.line, c))} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </Screen>
  )
}

function RowList({ rows }: { rows: ImportRow[] }) {
  const groups = new Map<string, ImportRow[]>()
  for (const r of rows) {
    const key = [r.folder, r.deck].filter(Boolean).join(': ') || 'Без колоды'
    groups.set(key, [...(groups.get(key) ?? []), r])
  }
  return (
    <>
      {[...groups].map(([name, list]) => (
        <section className="block" key={name}>
          <h2>
            {name}, {wordsCount(list.length)}
          </h2>
          <ul className="list words">
            {list.map((r) => (
              <li key={r.line} className="word">
                <span className="ru"><Ru>{r.ru}</Ru></span>
                <Ar className="ar-word">{r.ar}</Ar>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}

const Done = ({ result }: { result: ImportResult }) => (
  <Screen
    title="Готово"
    backTo="kolody"
    foot={
      result.unplaced.length > 0 ? (
        <>
          <button className="btn" onClick={() => go('kolody', true)}>
            Позже
          </button>
          <button className="btn main" onClick={() => go('otmetit', true)}>
            Отметить сейчас
          </button>
        </>
      ) : (
        <button className="btn main" onClick={() => go('kolody', true)}>
          К колодам
        </button>
      )
    }
  >
    <p style={{ fontSize: '1.375rem', fontWeight: 600 }}>Добавлено: {wordsCount(result.added)}</p>
    {result.replaced > 0 && <p>Заменено: {result.replaced}</p>}
    {result.skipped > 0 && <p>Пропущено: {result.skipped}</p>}
    {result.unplaced.length > 0 && (
      <div className="note">
        <p>
          В {plural(result.unplaced.length, 'примере', 'примерах', 'примерах')} слово не нашлось само. Нужно один раз нажать на него. Это можно сделать и позже: «Колоды» →
          «Отметить слово в примере».
        </p>
      </div>
    )}
    <Link to="nastroyki" className="link">
      Сохранить копию слов
    </Link>
  </Screen>
)
