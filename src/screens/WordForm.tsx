import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { Icon } from '../components/Icon.tsx'
import { ask, askNewDeck, NEW, toast } from '../components/dialogs.tsx'
import { Ar, PlacePicker, Ru, Screen, Segments } from '../components/ui.tsx'
import type { Deck, Folder, Word } from '../db/schema.ts'
import { loadSettings } from '../db/settings.ts'
import { addWord, allDecks, allFolders, allWords, deleteWord, findTwins, getAlive, updateWord, type NewPicture, type WordDraft } from '../db/store.ts'
import { usePicture } from '../hooks.ts'
import { shrinkPicture } from '../picture.ts'
import { hasArabic } from '../rules/arabic.ts'
import { byName } from '../rules/names.ts'
import { autoPlace, tokenize } from '../rules/place.ts'
import { back, snapshot } from '../router.ts'

const EMPTY: Omit<WordDraft, 'deckId'> = {
  ar: '', ru: '', type: null, plural: '', present: '', masdar: '', example: '', exampleRu: '', place: null, starred: 0,
}

interface Loaded {
  word: Word | null
  deckId: string
}

/** Экран добавления и правки слова. */
export function WordScreen({ id, deckId }: { id: string | null; deckId: string | null }) {
  const [loaded, setLoaded] = useState<Loaded | null | 'lost'>(null)
  useEffect(() => {
    void (async () => {
      const word = id ? await getAlive('word', id) : null
      if (id && !word) return setLoaded('lost')
      const decks = byName(await allDecks())
      const last = deckId ?? word?.deckId ?? (await loadSettings()).lastDeckId
      setLoaded({ word, deckId: decks.find((d) => d.id === last)?.id ?? decks[0]?.id ?? '' })
    })()
  }, [id, deckId])
  const title = id ? 'Изменить слово' : 'Новое слово'
  if (loaded === 'lost') {
    return (
      <Screen title="Не найдено" backTo="kolody">
        <p className="empty">Такого слова нет: возможно, его удалили.</p>
      </Screen>
    )
  }
  if (!loaded) return <Screen title={title} backTo="">{null}</Screen>
  return <WordForm title={title} word={loaded.word} startDeck={loaded.deckId} />
}

function WordForm({ title, word, startDeck }: { title: string; word: Word | null; startDeck: string }) {
  const lists = useLiveQuery(async () => ({ decks: await allDecks(), folders: await allFolders(), words: await allWords() }))
  const [draft, setDraft] = useState<WordDraft>(() =>
    word
      ? {
          deckId: word.deckId, ar: word.ar, ru: word.ru, type: word.type, plural: word.plural, present: word.present, masdar: word.masdar,
          example: word.example, exampleRu: word.exampleRu, place: word.place, starred: word.starred,
        }
      : { ...EMPTY, deckId: startDeck },
  )
  const [picture, setPicture] = useState<NewPicture | null | undefined>(undefined)
  const [more, setMore] = useState(() => !!word && !!(word.type || word.example || word.plural || word.present || word.masdar || word.hasImage))
  const [error, setError] = useState('')
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const arRef = useRef<HTMLInputElement>(null)

  const change = (patch: Partial<WordDraft>) => {
    setDirty(true)
    setError('')
    setDraft((d) => {
      const next = { ...d, ...patch }
      const formsChanged = ['ar', 'plural', 'present', 'masdar'].some((k) => k in patch)
      // Новый текст примера: ищем слово заново. Поменялось само слово: ищем, если место ещё не отмечено
      if ('example' in patch || (formsChanged && d.place === null)) next.place = autoPlace(next.example, next)
      return next
    })
  }

  const decks = lists?.decks ?? []
  const folders = lists?.folders ?? []
  const twins = findTwins(draft.ar, lists?.words ?? [], word?.id)

  const check = (): string => {
    if (!draft.deckId) return 'Выберите или создайте колоду.'
    if (!draft.ar.trim()) return 'Напишите слово по-арабски.'
    if (!hasArabic(draft.ar)) return 'В поле «Слово» нет арабских букв.'
    if (!draft.ru.trim()) return 'Напишите перевод.'
    return ''
  }

  const save = async (another: boolean) => {
    const problem = check()
    if (problem || busy) return setError(problem)
    const saved = draft
    const savedPicture = picture
    const here = snapshot()
    setBusy(true)
    if (another) {
      // Сразу, внутри нажатия: иначе айфон закроет клавиатуру
      setDraft({ ...EMPTY, deckId: saved.deckId })
      setPicture(undefined)
      setDirty(false)
      arRef.current?.focus()
    }
    try {
      if (word) await updateWord(word.id, saved, savedPicture)
      else await addWord(saved, savedPicture)
      toast('Сохранено')
      // Пока слово сохранялось, человек мог уже уйти на другой экран
      if (!another && snapshot() === here) back(`koloda/${saved.deckId}`)
    } catch (e) {
      console.error(e)
      setDraft(saved)
      setPicture(savedPicture)
      setDirty(true)
      setError('Не удалось сохранить. Возможно, на телефоне закончилось место.')
    } finally {
      setBusy(false)
    }
  }

  const leave = async () => {
    if (dirty && !(await ask('Уйти без сохранения?', 'То, что вы написали, пропадёт.', [{ label: 'Уйти', value: true, kind: 'danger' }], 'Остаться'))) return
    back()
  }

  const remove = async () => {
    if (!word) return
    const yes = await ask('Точно удалить?', <><Ar className="ar-word">{word.ar}</Ar> — <Ru>{word.ru}</Ru>. Вместе со словом удалится его прогресс.</>, [
      { label: 'Удалить', value: true, kind: 'danger' },
    ])
    if (!yes) return
    const here = snapshot()
    await deleteWord(word.id)
    toast('Слово удалено')
    if (snapshot() === here) back(`koloda/${word.deckId}`)
  }

  const pickDeck = async (value: string) => {
    if (value !== NEW) return change({ deckId: value })
    const created = await askNewDeck(folders)
    if (created) change({ deckId: created })
  }

  return (
    <Screen
      title={title}
      backTo=""
      onBack={() => void leave()}
      actions={
        <button className="icon-btn" aria-label="Важное" aria-pressed={draft.starred === 1} onClick={() => change({ starred: draft.starred ? 0 : 1 })}>
          <Icon name="star" className={draft.starred ? 'full' : ''} />
        </button>
      }
      foot={
        <>
          <button className={`btn ${word ? 'main' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => void save(false)}>
            Сохранить
          </button>
          {!word && (
            <button className="btn main" onMouseDown={(e) => e.preventDefault()} onClick={() => void save(true)}>
              Сохранить и добавить ещё
            </button>
          )}
        </>
      }
    >
      <div className="fields">
        <label className="field">
          <span>Колода</span>
          <DeckSelect decks={decks} folders={folders} value={draft.deckId} onChange={(v) => void pickDeck(v)} />
        </label>
        <ArabicField label="Слово" value={draft.ar} onChange={(ar) => change({ ar })} inputRef={arRef} />
        {twins.length > 0 && (
          <div className="note" style={{ marginTop: -6 }}>
            <p>Похожее слово уже есть. Если это другое слово, всё равно можно сохранить.</p>
            {twins.slice(0, 3).map((t) => (
              <p key={t.id}>
                <Ar className="ar-word">{t.ar}</Ar> — <Ru>{t.ru}</Ru>, колода «{decks.find((d) => d.id === t.deckId)?.name}»
              </p>
            ))}
          </div>
        )}
        <label className="field">
          <span>Перевод</span>
          <input className="input" value={draft.ru} onChange={(e) => change({ ru: e.target.value })} placeholder="Можно несколько через запятую" autoComplete="off" lang="ru" />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="button" className="more" aria-expanded={more} onClick={() => setMore(!more)}>
          Дополнительно <Icon name="down" />
        </button>
        {more && (
          <>
            <div className="field">
              <span>Тип</span>
              <Segments
                label="Тип слова"
                value={draft.type ?? ''}
                options={[
                  { value: 'ism', label: 'исм' },
                  { value: 'fil', label: "фи'ль" },
                  { value: 'harf', label: 'харф' },
                ]}
                onChange={(v) => change({ type: v === draft.type ? null : (v as WordDraft['type']) })}
              />
            </div>
            {(draft.type === 'ism' || draft.plural) && <ArabicField label="Мн. число" value={draft.plural} onChange={(plural) => change({ plural })} />}
            {(draft.type === 'fil' || draft.present) && <ArabicField label="Настоящее время" value={draft.present} onChange={(present) => change({ present })} />}
            {(draft.type === 'fil' || draft.masdar) && <ArabicField label="Масдар" value={draft.masdar} onChange={(masdar) => change({ masdar })} />}
            <ArabicField label="Пример" value={draft.example} onChange={(example) => change({ example })} multiline />
            {tokenize(draft.example).length > 0 && draft.ar && (
              <div className="field">
                <span>Какое слово примера учим</span>
                <small>{draft.place === null ? 'Нажмите на нужное слово.' : 'Если отмечено не то, нажмите на нужное.'}</small>
                <PlacePicker example={draft.example} place={draft.place} onPick={(place) => { setDirty(true); setDraft((d) => ({ ...d, place })) }} />
              </div>
            )}
            <label className="field">
              <span>Перевод примера</span>
              <textarea className="input" rows={2} value={draft.exampleRu} onChange={(e) => change({ exampleRu: e.target.value })} lang="ru" />
            </label>
            <PictureField word={word} picture={picture} onChange={(p) => { setDirty(true); setPicture(p) }} />
          </>
        )}
        {word && (
          <button type="button" className="link" style={{ color: 'var(--bad)' }} onClick={() => void remove()}>
            Удалить слово
          </button>
        )}
      </div>
    </Screen>
  )
}

function ArabicField(p: { label: string; value: string; onChange: (v: string) => void; multiline?: boolean; inputRef?: RefObject<HTMLInputElement | null> }) {
  const common = {
    className: 'input ar',
    dir: 'rtl',
    lang: 'ar',
    value: p.value,
    autoComplete: 'off',
    autoCorrect: 'off',
    autoCapitalize: 'off',
    spellCheck: false,
    'data-harakat': '',
  } as const
  return (
    <label className="field">
      <span>{p.label}</span>
      {p.multiline ? (
        <textarea {...common} rows={2} onChange={(e) => p.onChange(e.target.value.replace(/\n/g, ' '))} />
      ) : (
        <input {...common} ref={p.inputRef} onChange={(e) => p.onChange(e.target.value)} />
      )}
    </label>
  )
}

export function DeckSelect({ decks, folders, value, onChange }: { decks: Deck[]; folders: Folder[]; value: string; onChange: (v: string) => void }) {
  const loose = byName(decks.filter((d) => !folders.some((f) => f.id === d.folderId)))
  const option = (d: Deck) => (
    <option key={d.id} value={d.id}>
      {d.name}
    </option>
  )
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
      {!value && <option value="">Выберите колоду</option>}
      {loose.map(option)}
      {byName(folders).map((f) => {
        const inside = byName(decks.filter((d) => d.folderId === f.id))
        return inside.length > 0 ? (
          <optgroup key={f.id} label={f.name}>
            {inside.map(option)}
          </optgroup>
        ) : null
      })}
      <option value={NEW}>+ Новая колода</option>
    </select>
  )
}

function PictureField({ word, picture, onChange }: { word: Word | null; picture: NewPicture | null | undefined; onChange: (p: NewPicture | null) => void }) {
  const stored = usePicture(word?.hasImage && picture === undefined ? word.id : null)
  const [preview, setPreview] = useState<string | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!picture) return setPreview(null)
    const url = URL.createObjectURL(new Blob([picture.data], { type: picture.mime }))
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [picture])
  const url = preview ?? stored
  const pick = async (file: File | undefined) => {
    if (!file) return
    setError('')
    try {
      onChange(await shrinkPicture(file))
    } catch {
      setError('Эта картинка не открывается. Попробуйте другую.')
    }
  }
  return (
    <div className="field">
      <span>Картинка</span>
      {url && <img className="photo" src={url} alt="Картинка к слову" />}
      <div className="row">
        <label className="btn">
          <Icon name="photo" /> {url ? 'Заменить' : 'Выбрать картинку'}
          <input type="file" accept="image/*" style={{ position: 'absolute', opacity: 0, width: 1, height: 1 }} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        {url && (
          <button type="button" className="btn" onClick={() => onChange(null)}>
            Убрать
          </button>
        )}
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  )
}
