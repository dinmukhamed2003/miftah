import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Screen, WordItem } from '../components/ui.tsx'
import { allDecks, allWords } from '../db/store.ts'
import { hasArabic, ruKey, softKey } from '../rules/arabic.ts'
import { wordsCount } from '../rules/names.ts'

/** «дом» сначала находит «дом», а потом «уведомлять». */
const startsWord = (ru: string, q: string) => ` ${ruKey(ru).replace(/[^\p{L}\p{N}]+/gu, ' ')}`.includes(` ${ruKey(q)}`)

const LIMIT = 100
let lastQuery = ''

export function SearchScreen() {
  const [query, setQuery] = useState(lastQuery)
  const data = useLiveQuery(async () => ({ words: await allWords(), decks: new Map((await allDecks()).map((d) => [d.id, d.name])) }))
  const q = query.trim()
  const found = !data || !q
    ? []
    : hasArabic(q)
      ? data.words.filter((w) => [w.ar, w.plural, w.present, w.masdar].some((f) => softKey(f).includes(softKey(q))))
      : data.words.filter((w) => ruKey(w.ru).includes(ruKey(q))).sort((a, b) => Number(startsWord(b.ru, q)) - Number(startsWord(a.ru, q)))
  return (
    <Screen title="Поиск" backTo="">
      <input
        className="input"
        type="search"
        aria-label="Поиск"
        placeholder="По-арабски или по-русски"
        value={query}
        dir="auto"
        autoFocus
        autoComplete="off"
        onChange={(e) => {
          lastQuery = e.target.value
          setQuery(e.target.value)
        }}
      />
      {q && data && (
        <section className="block" style={{ marginTop: 18 }}>
          <h2>{found.length > 0 ? `Нашлось: ${wordsCount(found.length)}` : 'Ничего не нашлось'}</h2>
          {found.length > 0 && (
            <ul className="list words">
              {found.slice(0, LIMIT).map((w) => (
                <li key={w.id}>
                  <WordItem word={w} note={data.decks.get(w.deckId)} />
                </li>
              ))}
            </ul>
          )}
          {found.length > LIMIT && <p className="muted small" style={{ marginTop: 10 }}>Показаны первые {LIMIT}. Напишите точнее.</p>}
        </section>
      )}
    </Screen>
  )
}
