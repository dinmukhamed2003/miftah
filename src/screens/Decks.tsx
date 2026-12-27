import { useLiveQuery } from 'dexie-react-hooks'
import { Icon } from '../components/Icon.tsx'
import { ask, askFolder, askName, askNewDeck, toast } from '../components/dialogs.tsx'
import { Bar, Link, Screen, WordItem } from '../components/ui.tsx'
import { db, type Deck, type Word } from '../db/schema.ts'
import {
  allDecks, allFolders, allWords, createFolder, deleteDeck, deleteFolder, getAlive, moveDeck, renameDeck, renameFolder,
} from '../db/store.ts'
import { byName, plural, wordsCount } from '../rules/names.ts'
import { back, go } from '../router.ts'
import { cardsUrl, isStarted, lessonUrl, offersOf, viewDeck } from '../study.ts'
import { MenuItem } from './Practice.tsx'
import { askTest, OfferNote } from './RunEnd.tsx'

interface Totals {
  total: number
  started: number
}

async function deckTotals(words: Word[]): Promise<Map<string, Totals>> {
  // Одним чтением: по слову за раз на большом списке заметно медленнее
  const progress = new Map((await db.progress.toArray()).map((p) => [p.id, p]))
  const map = new Map<string, Totals>()
  for (const w of words) {
    const t = map.get(w.deckId) ?? { total: 0, started: 0 }
    t.total++
    if (isStarted(progress.get(w.id))) t.started++
    map.set(w.deckId, t)
  }
  return map
}

const NONE: Totals = { total: 0, started: 0 }

const DeckItem = ({ deck, totals }: { deck: Deck; totals: Totals }) => (
  <Link to={`koloda/${deck.id}`} className="item">
    <Icon name="decks" />
    <span>
      <span className="t">{deck.name}</span>
      <br />
      <span className="muted small">{wordsCount(totals.total)}</span>
    </span>
    <Icon name="go" className="go" />
    <Bar value={totals.started} total={totals.total} />
  </Link>
)

export function DecksScreen() {
  const data = useLiveQuery(async () => {
    const words = await allWords()
    return {
      folders: byName(await allFolders()),
      decks: byName(await allDecks()),
      totals: await deckTotals(words),
      unplaced: words.filter((w) => w.example && w.place === null).length,
      starred: words.filter((w) => w.starred).length,
      paused: words.filter((w) => w.paused).length,
    }
  })
  if (!data) return <Screen title="Колоды">{null}</Screen>
  const { folders, decks, totals, unplaced, starred, paused } = data
  const loose = decks.filter((d) => !folders.some((f) => f.id === d.folderId))

  const newFolder = async () => {
    const name = await askName('Новая папка', 'Название папки')
    if (name) await createFolder(name)
  }
  const newDeck = async () => {
    const id = await askNewDeck(folders)
    if (id) go(`koloda/${id}`)
  }

  return (
    <Screen
      title="Колоды"
      foot={
        <>
          <button className="btn" onClick={() => void newFolder()}>
            Новая папка
          </button>
          <button className="btn main" onClick={() => void newDeck()}>
            Новая колода
          </button>
        </>
      }
    >
      {folders.length > 0 && (
        <section className="block">
          <h2>Папки</h2>
          <ul className="list">
            {folders.map((f) => {
              const inside = decks.filter((d) => d.folderId === f.id)
              const sum = inside.reduce(
                (a, d) => {
                  const t = totals.get(d.id) ?? NONE
                  return { total: a.total + t.total, started: a.started + t.started }
                },
                { ...NONE },
              )
              return (
                <li key={f.id}>
                  <Link to={`papka/${f.id}`} className="item">
                    <Icon name="folder" />
                    <span>
                      <span className="t">{f.name}</span>
                      <br />
                      <span className="muted small">
                        {plural(inside.length, 'колода', 'колоды', 'колод')}, {wordsCount(sum.total)}
                      </span>
                    </span>
                    <Icon name="go" className="go" />
                    <Bar value={sum.started} total={sum.total} />
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>
      )}
      {loose.length > 0 && (
        <section className="block">
          {folders.length > 0 && <h2>Без папки</h2>}
          <ul className="list">
            {loose.map((d) => (
              <li key={d.id}>
                <DeckItem deck={d} totals={totals.get(d.id) ?? NONE} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {folders.length + decks.length === 0 && <p className="empty">Колод пока нет. Создайте первую и добавьте в неё слова.</p>}
      <ul className="list" style={{ marginTop: 26 }}>
        {totals.size > 0 && (
          <>
            <MenuItem to="ekzamen" icon="exam" title="Учить перед экзаменом" text="Все слова выбранных колод карточками" />
            <MenuItem to="vazhnye" icon="star" title={starred > 0 ? `Важные слова: ${starred}` : 'Важные слова'} />
            <MenuItem to="otlozhennye" icon="pause" title={paused > 0 ? `Отложенные слова: ${paused}` : 'Отложенные слова'} />
          </>
        )}
        <MenuItem to="zabrat" icon="share" title="Забрать колоду" text="По коду или ссылке от другого человека" />
      </ul>
      {unplaced > 0 && (
        <section className="block">
          <h2>Нужно ваше внимание</h2>
          <ul className="list">
            <li>
              <Link to="otmetit" className="item">
                <Icon name="target" />
                <span>
                  <span className="t">Отметить слово в примере</span>
                  <br />
                  <span className="muted small">Осталось: {unplaced}</span>
                </span>
                <Icon name="go" className="go" />
              </Link>
            </li>
          </ul>
        </section>
      )}
    </Screen>
  )
}

const Lost = ({ text }: { text: string }) => (
  <Screen title="Не найдено" backTo="kolody">
    <p className="empty">{text}</p>
  </Screen>
)

export function FolderScreen({ id }: { id: string }) {
  const data = useLiveQuery(
    async () => ({
      folder: await getAlive('folder', id),
      folders: await allFolders(),
      decks: byName((await allDecks()).filter((d) => d.folderId === id)),
      totals: await deckTotals(await allWords()),
    }),
    [id],
  )
  if (!data) return <Screen title="" backTo="kolody">{null}</Screen>
  const { folder, folders, decks, totals } = data
  if (!folder) return <Lost text="Такой папки нет: возможно, её удалили." />
  const total = decks.reduce((n, d) => n + (totals.get(d.id)?.total ?? 0), 0)

  const menu = async () => {
    const what = await ask<'name' | 'delete'>(folder.name, null, [
      { label: 'Переименовать', value: 'name' },
      { label: 'Удалить папку', value: 'delete' },
    ])
    if (what === 'name') {
      const name = await askName('Переименовать папку', 'Название папки', folder.name)
      if (name) await renameFolder(id, name)
    }
    if (what === 'delete') {
      const how = await ask<'folder' | 'all'>(
        `Точно удалить папку «${folder.name}»?`,
        decks.length > 0 && `Внутри ${plural(decks.length, 'колода', 'колоды', 'колод')} и ${wordsCount(total)}. Удалённые слова вернуть нельзя.`,
        decks.length > 0
          ? [
              { label: 'Удалить папку, колоды оставить', value: 'folder' },
              { label: 'Удалить вместе с колодами и словами', value: 'all', kind: 'danger' },
            ]
          : [{ label: 'Удалить', value: 'folder', kind: 'danger' }],
      )
      if (!how) return
      back('kolody')
      await deleteFolder(id, how === 'all')
      toast('Папка удалена')
    }
  }

  return (
    <Screen
      title={folder.name}
      backTo="kolody"
      actions={
        <button className="icon-btn" aria-label="Действия с папкой" onClick={() => void menu()}>
          <Icon name="menu" />
        </button>
      }
      foot={
        <>
          <button className="btn" onClick={() => void askNewDeck(folders, id).then((d) => d && go(`koloda/${d}`))}>
            Новая колода
          </button>
          {total > 0 && (
            <button className="btn main" onClick={() => go(lessonUrl({ kind: 'folder', id }))}>
              Учить всю папку
            </button>
          )}
        </>
      }
    >
      {decks.length > 0 ? (
        <ul className="list">
          {decks.map((d) => (
            <li key={d.id}>
              <DeckItem deck={d} totals={totals.get(d.id) ?? NONE} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">В папке пока нет колод.</p>
      )}
    </Screen>
  )
}

export function DeckScreen({ id }: { id: string }) {
  const data = useLiveQuery(async () => {
    const deck = await getAlive('deck', id)
    return { view: deck && (await viewDeck(deck)), folders: await allFolders() }
  }, [id])
  if (!data) return <Screen title="" backTo="kolody">{null}</Screen>
  const { view, folders } = data
  if (!view) return <Lost text="Такой колоды нет: возможно, её удалили." />
  const { deck, words, parts, started } = view
  const folder = folders.find((f) => f.id === deck.folderId)

  const menu = async () => {
    const what = await ask<'name' | 'move' | 'share' | 'delete'>(deck.name, null, [
      ...(words.length > 0 ? [{ label: 'Поделиться', value: 'share' as const }] : []),
      { label: 'Переименовать', value: 'name' },
      { label: 'Перенести в папку', value: 'move' },
      { label: 'Удалить колоду', value: 'delete' },
    ])
    if (what === 'name') {
      const name = await askName('Переименовать колоду', 'Название колоды', deck.name)
      if (name) await renameDeck(id, name)
    }
    if (what === 'share') go(`podelitsya/${id}`)
    if (what === 'move') {
      const to = await askFolder(folders, deck.folderId)
      if (to !== null) {
        await moveDeck(id, to || null)
        toast('Колода перенесена')
      }
    }
    if (what === 'delete') {
      const yes = await ask(`Точно удалить колоду «${deck.name}»?`, words.length > 0 && `Вместе с ней удалится ${wordsCount(words.length)}. Вернуть их нельзя.`, [
        { label: 'Удалить', value: true, kind: 'danger' },
      ])
      if (!yes) return
      back('kolody')
      await deleteDeck(id)
      toast('Колода удалена')
    }
  }

  return (
    <Screen
      title={deck.name}
      backTo="kolody"
      actions={
        <button className="icon-btn" aria-label="Действия с колодой" onClick={() => void menu()}>
          <Icon name="menu" />
        </button>
      }
      foot={
        <>
          <button className="btn" onClick={() => go(`slovo/novoe?koloda=${id}`)}>
            Добавить слово
          </button>
          {words.length > 0 && (
            <button className="btn main" onClick={() => go(lessonUrl({ kind: 'deck', id }))}>
              Учить колоду
            </button>
          )}
        </>
      }
    >
      <div className="stack">
        <p className="muted">
          {wordsCount(words.length)}
          {folder && `, папка «${folder.name}»`}
        </p>
        {words.length > 0 && <Bar value={started} total={words.length} />}
        <OfferNote offers={offersOf(view)} />
      </div>
      {parts.length > 1 && (
        <section className="block" style={{ marginTop: 22 }}>
          <h2>Части</h2>
          <div className="parts">
            {parts.map((p) => (
              <Link key={p.number} to={lessonUrl({ kind: 'part', id, part: p.number })} className={`part ${p.state}`}>
                <b>
                  {p.state === 'done' && <Icon name="check" />}
                  {p.state === 'now' && <Icon name="play" className="full" />}
                  Часть {p.number}
                </b>
                <span className="muted small">{wordsCount(p.total)}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
      {words.length > 0 && (
        <ul className="list" style={{ marginTop: 22 }}>
          <li>
            <button className="item" onClick={() => void askTest(id)}>
              <Icon name="test" />
              <span className="t">Тест по колоде</span>
              <Icon name="go" className="go" />
            </button>
          </li>
          <li>
            <Link to={cardsUrl({ kind: 'deck', id })} className="item">
              <Icon name="exam" />
              <span className="t">Учить перед экзаменом</span>
              <Icon name="go" className="go" />
            </Link>
          </li>
        </ul>
      )}
      {words.length > 0 ? (
        <section className="block" style={{ marginTop: 22 }}>
          <h2>Слова</h2>
          <ul className="list words">
            {words.map((w) => (
              <li key={w.id}>
                <WordItem word={w} note={w.paused ? 'отложено' : undefined} />
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="empty">В колоде пока нет слов.</p>
      )}
    </Screen>
  )
}
