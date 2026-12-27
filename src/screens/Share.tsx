import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState, type FormEvent } from 'react'
import { cleanCode, showCode } from '../../supabase/functions/_shared/code.ts'
import { ask, toast } from '../components/dialogs.tsx'
import { Icon } from '../components/Icon.tsx'
import { Ar, Ru, Screen } from '../components/ui.tsx'
import { copyText } from '../copy.ts'
import { readAccount } from '../db/base.ts'
import type { Deck } from '../db/schema.ts'
import { getAlive } from '../db/store.ts'
import { wordsCount } from '../rules/names.ts'
import { go, snapshot } from '../router.ts'
import { findShare, linkOf, makeShare, sharesOf, stopShare, takeShare, type Found, type Share } from '../server/share.ts'
import { textOf } from '../server/trouble.ts'
import { NoAccount } from './Account.tsx'

const when = (iso: string) => new Date(iso).toLocaleDateString('ru', { day: 'numeric', month: 'long' })

/** «Поделиться»: снимок колоды и код к нему. */
export function ShareScreen({ id }: { id: string }) {
  const deck = useLiveQuery(() => getAlive('deck', id), [id])
  if (!readAccount()) return <NoAccount title="Поделиться" />
  if (deck === undefined) return <Screen title="Поделиться" backTo={`koloda/${id}`}>{null}</Screen>
  if (!deck) {
    return (
      <Screen title="Не найдено" backTo="kolody">
        <p className="empty">Такой колоды нет: возможно, её удалили.</p>
      </Screen>
    )
  }
  return <Shares deck={deck} />
}

function Shares({ deck }: { deck: Deck }) {
  const [list, setList] = useState<Share[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const load = () => {
    setError('')
    sharesOf(deck.id).then(setList, (e) => setError(textOf(e)))
  }
  useEffect(load, [deck.id])

  const run = async (work: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    try {
      await work()
      setList(await sharesOf(deck.id))
    } catch (e) {
      toast(textOf(e))
    } finally {
      setBusy(false)
    }
  }
  const stop = async (code: string) => {
    if (await ask('Отключить код?', 'По нему больше нельзя будет забрать колоду. У тех, кто уже забрал, она останется.', [{ label: 'Отключить', value: true, kind: 'danger' }])) {
      await run(() => stopShare(code))
    }
  }
  const send = async (code: string) => {
    const text = `Колода «${deck.name}» для Мифтаха. Код: ${showCode(code)}`
    if (!navigator.share) return copyText(`${text}\n${linkOf(code)}`, 'Ссылка скопирована')
    // Закрыли «Поделиться» и ничего не выбрали: это не ошибка
    await navigator.share({ text, url: linkOf(code) }).catch(() => null)
  }

  return (
    <Screen
      title={`Поделиться: ${deck.name}`}
      backTo={`koloda/${deck.id}`}
      foot={
        list?.length === 0 && (
          <button className="btn main" disabled={busy} onClick={() => void run(() => makeShare(deck))}>
            {busy ? 'Готовим снимок…' : 'Создать код'}
          </button>
        )
      }
    >
      {error && (
        <div className="empty">
          <p role="alert">{error}</p>
          <button className="btn" onClick={load}>Попробовать ещё раз</button>
        </div>
      )}
      {!list && !error && <p className="empty">Загружаем…</p>}
      {list?.length === 0 && (
        <div className="stack">
          <p>Приложение сделает снимок колоды и код к нему. По коду другой человек получит свою копию слов с переводами, примерами и картинками.</p>
          <p className="muted">Ваш прогресс, важные и отложенные слова и ваши предложения не передаются.</p>
        </div>
      )}
      {list?.map((s) => (
        <section className="block sheet" key={s.code}>
          <p className="code">{showCode(s.code)}</p>
          <p className="muted small" style={{ marginTop: 6 }}>
            Снимок от {when(s.created_at)}, {wordsCount(s.words)}. Если вы потом исправите колоду, в снимок это не попадёт.
          </p>
          <div className="stack" style={{ marginTop: 14 }}>
            <button className="btn main wide" onClick={() => void send(s.code)}>
              <Icon name="share" /> Отправить ссылку
            </button>
            <button className="btn wide" onClick={() => copyText(showCode(s.code), 'Код скопирован')}>
              <Icon name="copy" /> Скопировать код
            </button>
            <button className="btn wide" disabled={busy} onClick={() => void stop(s.code)}>
              Отключить код
            </button>
          </div>
        </section>
      ))}
    </Screen>
  )
}

/** «Забрать колоду»: код или ссылка целиком. */
export function TakeScreen() {
  const [text, setText] = useState('')
  const [found, setFound] = useState<Found | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (!readAccount()) return <NoAccount title="Забрать колоду" />

  const run = async (work: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (e) {
      setError(textOf(e))
    } finally {
      setBusy(false)
    }
  }
  const find = (e: FormEvent) => {
    e.preventDefault()
    const code = cleanCode(text)
    if (!code) return setError('Это не похоже на код. В нём 12 букв и цифр.')
    void run(async () => setFound(await findShare(code)))
  }
  const take = () =>
    void run(async () => {
      const { deckId, lost } = await takeShare(found!)
      toast(lost > 0 ? `Колода добавлена. Не загрузилось картинок: ${lost}` : 'Колода добавлена')
      // Пока качались картинки, человек мог уйти на другой экран
      if (snapshot().startsWith('zabrat')) go(`koloda/${deckId}`, true)
    })

  if (found) {
    return (
      <Screen
        title="Забрать колоду"
        backTo="kolody"
        onBack={() => setFound(null)}
        foot={
          <button key="take" className="btn main" disabled={busy} onClick={take}>
            {busy ? 'Добавляем…' : 'Добавить колоду'}
          </button>
        }
      >
        <div className="sheet">
          <h2>{found.name}</h2>
          <p className="muted">{wordsCount(found.words.length)}</p>
          <ul className="words" style={{ marginTop: 12 }}>
            {found.words.slice(0, 5).map((w, i) => (
              <li key={i} className="word">
                <span className="ru"><Ru>{w.ru}</Ru></span>
                <Ar className="ar-word">{w.ar}</Ar>
              </li>
            ))}
          </ul>
        </div>
        <p className="muted small" style={{ marginTop: 12 }}>У вас будет своя копия, прогресс начнётся с нуля.</p>
        {error && <p className="error" role="alert" style={{ marginTop: 14 }}>{error}</p>}
      </Screen>
    )
  }
  return (
    <Screen
      title="Забрать колоду"
      backTo="kolody"
      foot={
        <button key="find" form="kod" className="btn main" disabled={busy || !text.trim()}>
          {busy ? 'Ищем…' : 'Найти колоду'}
        </button>
      }
    >
      <form id="kod" onSubmit={find}>
        <label className="field">
          <span>Код или ссылка</span>
          <input className="input" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
        </label>
      </form>
      {error && <p className="error" role="alert" style={{ marginTop: 14 }}>{error}</p>}
    </Screen>
  )
}

/** Страница по ссылке. На айфоне она открывается в Safari, а не в приложении, поэтому главное здесь сам код. */
export function CodePage({ raw }: { raw: string }) {
  const code = cleanCode(raw)
  if (!code) {
    return (
      <Screen title="Ссылка неполная">
        <p className="empty">Попросите прислать ссылку ещё раз.</p>
      </Screen>
    )
  }
  return (
    <Screen
      title="Вам прислали колоду"
      foot={
        <button className="btn main" onClick={() => copyText(showCode(code), 'Код скопирован')}>
          <Icon name="copy" /> Скопировать
        </button>
      }
    >
      <p className="muted">Код колоды</p>
      <p className="code big">{showCode(code)}</p>
      <ol className="steps short">
        <li>Откройте Мифтах</li>
        <li>«Колоды»</li>
        <li>«Забрать колоду»</li>
        <li>Вставьте код</li>
      </ol>
    </Screen>
  )
}
