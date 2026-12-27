import { useLiveQuery } from 'dexie-react-hooks'
import { useState, type FormEvent, type ReactNode } from 'react'
import { saveBackup } from '../backupFile.ts'
import { ask, askName, toast } from '../components/dialogs.tsx'
import { Icon } from '../components/Icon.tsx'
import { Link, Screen } from '../components/ui.tsx'
import { readAccount } from '../db/base.ts'
import { db } from '../db/schema.ts'
import { ownWordsCount } from '../db/store.ts'
import { plural, wordsCount } from '../rules/names.ts'
import { back } from '../router.ts'
import { call, changePassword, enter, removeAccount, rename, signIn, signOut, wordsToMove } from '../server/account.ts'
import { dropSession } from '../server/client.ts'
import { syncNow, usePhase } from '../server/live.ts'
import { textOf } from '../server/trouble.ts'

const MIN_PASSWORD = 8

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}

function Password(p: { label: string; hint?: string; value: string; onChange: (v: string) => void; fresh?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="field">
      <div className="between">
        <label className="label" htmlFor={`pole-${p.label}`}>{p.label}</label>
        <button type="button" className="link" aria-pressed={open} onClick={() => setOpen(!open)}>
          {open ? 'Скрыть' : 'Показать'}
        </button>
      </div>
      <input
        id={`pole-${p.label}`}
        className="input"
        type={open ? 'text' : 'password'}
        autoComplete={p.fresh ? 'new-password' : 'current-password'}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={p.value}
        onChange={(e) => p.onChange(e.target.value)}
      />
      {p.hint && <small>{p.hint}</small>}
    </div>
  )
}

/** Кнопка отправки не даёт нажать второй раз, пока ждём сервер. */
function useSend() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const send = async (work: () => Promise<void>) => {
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
  return { busy, error, setError, send }
}

/** Вход и регистрация по коду приглашения. */
export function SignInScreen({ onLater }: { onLater?: (() => void) | undefined }) {
  const known = readAccount()
  const [fresh, setFresh] = useState(false)
  const [email, setEmail] = useState(known?.email ?? '')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const { busy, error, setError, send } = useSend()
  const own = useLiveQuery(() => (known ? 0 : ownWordsCount()), [])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void send(async () => {
      if (fresh) await call('join', { code, name, email, password })
      const a = await signIn(email, password)
      const n = await wordsToMove(a)
      let move: boolean | null = true
      if (n > 0) {
        move = await ask('Это ваши слова?', `На этом телефоне уже есть ${wordsCount(n)}. Перенести их в ваш аккаунт?`, [
          { label: 'Да, перенести', value: true, kind: 'main' },
          { label: 'Нет, это не мои', value: false },
        ])
        if (move === null) return dropSession()
      }
      await enter(a, move)
    })
  }
  const ready = email.trim() && password && (!fresh || (name.trim() && code.trim()))

  return (
    <form className="screen" onSubmit={submit}>
      <header className="head">
        {known && (
          <button type="button" className="icon-btn" aria-label="Назад" onClick={() => back('')}>
            <Icon name="back" />
          </button>
        )}
        <h1>{fresh ? 'Новый аккаунт' : 'Вход'}</h1>
      </header>
      <div className="body">
        {!!own && <p className="note">Слова на этом телефоне целы: {wordsCount(own)}. После входа их можно перенести в ваш аккаунт.</p>}
        {known && <p className="note">Сервер просит войти снова. Слова на телефоне целы.</p>}
        <div className="fields">
          {fresh && (
            <>
              <Field label="Код приглашения" hint="Его даёт владелец приложения.">
                <input className="input" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
              </Field>
              <Field label="Ваше имя">
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" maxLength={60} />
              </Field>
            </>
          )}
          <Field label="Почта" {...(fresh ? { hint: 'Писем не будет, она нужна только для входа.' } : {})}>
            <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
          </Field>
          <Password label="Пароль" value={password} onChange={setPassword} fresh={fresh} {...(fresh ? { hint: `Не меньше ${MIN_PASSWORD} знаков. Запишите его.` } : {})} />
        </div>
        {error && <p className="error" role="alert" style={{ marginTop: 14 }}>{error}</p>}
        <div className="stack" style={{ marginTop: 20, justifyItems: 'start' }}>
          <button type="button" className="link" onClick={() => { setFresh(!fresh); setError('') }}>
            {fresh ? 'У меня уже есть аккаунт' : 'Зарегистрироваться по коду приглашения'}
          </button>
          {onLater && (
            <button type="button" className="link" onClick={onLater}>
              Войти позже
            </button>
          )}
        </div>
        {!fresh && <p className="muted small" style={{ marginTop: 20 }}>Забыли пароль? Владелец приложения поставит вам временный.</p>}
      </div>
      <footer className="foot">
        <button className="btn main" disabled={!ready || busy}>
          {busy ? 'Подождите…' : fresh ? 'Создать аккаунт' : 'Войти'}
        </button>
      </footer>
    </form>
  )
}

/** Смена пароля. forced: вошли с временным, без своего дальше нельзя. */
export function PasswordScreen({ forced = false }: { forced?: boolean }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const { busy, error, send } = useSend()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void send(async () => {
      await changePassword(next, forced ? undefined : current)
      toast('Пароль сменён')
      if (forced) window.location.reload()
      else back('nastroyki')
    })
  }
  return (
    <form className="screen" onSubmit={submit}>
      <header className="head">
        {!forced && (
          <button type="button" className="icon-btn" aria-label="Назад" onClick={() => back('nastroyki')}>
            <Icon name="back" />
          </button>
        )}
        <h1>{forced ? 'Придумайте свой пароль' : 'Смена пароля'}</h1>
      </header>
      <div className="body">
        {forced && <p className="note">Вы вошли с временным паролем. Придумайте новый, его будете знать только вы.</p>}
        <div className="fields">
          {!forced && <Password label="Нынешний пароль" value={current} onChange={setCurrent} />}
          <Password label="Новый пароль" value={next} onChange={setNext} fresh hint={`Не меньше ${MIN_PASSWORD} знаков. Запишите его.`} />
        </div>
        {!forced && <p className="muted small" style={{ marginTop: 16 }}>На других телефонах нужно будет войти снова.</p>}
        {error && <p className="error" role="alert" style={{ marginTop: 14 }}>{error}</p>}
      </div>
      <footer className="foot">
        <button className="btn main" disabled={busy || !next || (!forced && !current)}>
          {busy ? 'Подождите…' : 'Сохранить пароль'}
        </button>
      </footer>
    </form>
  )
}

/** Первый вход на новом телефоне: слова ещё едут с сервера. */
export function LoadingScreen() {
  const phase = usePhase()
  const stuck = phase === 'wait' || phase === 'login'
  return (
    <section className="screen">
      <div className="body" style={{ display: 'grid', alignContent: 'center', textAlign: 'center', gap: 16 }}>
        <h1>{stuck ? 'Нет связи с сервером' : 'Загружаем ваши слова…'}</h1>
        <p className="muted">{stuck ? 'Для первого входа нужен интернет. Потом приложение будет работать и без него.' : 'Это нужно один раз на каждом телефоне.'}</p>
        {stuck && (
          <div className="stack">
            <button className="btn main wide" onClick={() => void syncNow()}>
              Попробовать ещё раз
            </button>
            <button className="btn wide" onClick={() => void signOut()}>
              Выйти
            </button>
          </div>
        )}
      </div>
    </section>
  )
}

/** «Сохранено» или «Ждёт интернета». */
export function SyncSign() {
  const phase = usePhase()
  const waiting = useLiveQuery(async () => {
    const all = await db.outbox.toArray()
    return { all: all.length, refused: all.filter((o) => o.refused).length }
  })
  if (!readAccount() || !waiting) return null
  if (phase === 'login') {
    return (
      <Link to="vhod" className="sync">
        <Icon name="alert" /> Войдите снова
      </Link>
    )
  }
  const text = waiting.all === 0 ? 'Сохранено' : phase === 'wait' ? 'Ждёт интернета' : waiting.all === waiting.refused ? 'Сохранилось не всё' : 'Отправляется'
  return (
    <span className="sync">
      <Icon name={waiting.all === 0 ? 'check' : 'timer'} /> {text}
    </span>
  )
}

async function leave(): Promise<void> {
  if ((await db.outbox.count()) > 0) await syncNow()
  const n = await db.outbox.count()
  const yes = await ask(
    'Выйти из аккаунта?',
    n > 0
      ? `На сервер ещё не отправлено: ${plural(n, 'изменение', 'изменения', 'изменений')}. Они останутся на этом телефоне и отправятся, когда вы войдёте снова.`
      : 'Всё сохранено на сервере. Чтобы продолжить учёбу, нужно будет войти снова.',
    [{ label: 'Выйти', value: true, kind: n > 0 ? 'danger' : 'main' }],
  )
  if (yes) await signOut()
}

async function remove(owner: boolean): Promise<void> {
  const first = await ask<'copy' | 'go'>('Удалить аккаунт?', 'Удалятся все ваши слова, картинки и прогресс: и на сервере, и на этом телефоне. Вернуть их будет нельзя.', [
    { label: 'Сначала сохранить копию', value: 'copy', kind: 'main' },
    { label: 'Удалить аккаунт', value: 'go', kind: 'danger' },
  ])
  if (first === 'copy') return saveBackup()
  if (!first) return
  const sure = await ask('Точно удалить навсегда?', owner && 'Вы владелец. Без вас никто не сможет пригласить нового человека и сбросить забытый пароль.', [
    { label: 'Да, удалить навсегда', value: true, kind: 'danger' },
  ])
  if (!sure) return
  try {
    await removeAccount()
  } catch (e) {
    toast(textOf(e))
  }
}

/** «Аккаунт» в настройках. */
export function AccountBlock() {
  const [me, setMe] = useState(readAccount)
  if (!me) {
    return (
      <section className="block">
        <h2>Аккаунт</h2>
        <div className="sheet">
          <p>Вы ещё не вошли. После входа копия слов будет храниться на сервере, и их можно будет открыть на другом телефоне.</p>
          <Link to="vhod" className="btn main wide" style={{ marginTop: 14 }}>
            Войти
          </Link>
        </div>
      </section>
    )
  }
  const newName = async () => {
    const name = await askName('Ваше имя', 'Имя', me.name)
    if (!name) return
    try {
      await rename(name.slice(0, 60))
      setMe(readAccount())
    } catch (e) {
      toast(textOf(e))
    }
  }
  const row = (text: string, onClick: () => void) => (
    <li>
      <button className="item plain" onClick={onClick}>
        <span className="t">{text}</span>
      </button>
    </li>
  )
  return (
    <section className="block">
      <h2>Аккаунт</h2>
      <ul className="list">
        <li>
          <div className="item plain">
            <span>
              <span className="t">{me.name || 'Имя не указано'}</span>
              <br />
              <span className="muted small" style={{ overflowWrap: 'anywhere' }}>{me.email}</span>
            </span>
            <SyncSign />
          </div>
        </li>
        {me.owner && (
          <li>
            <Link to="semya" className="item plain">
              <span className="t">Семья</span>
              <Icon name="go" className="go" />
            </Link>
          </li>
        )}
        {row('Изменить имя', () => void newName())}
        <li>
          <Link to="parol" className="item plain">
            <span className="t">Сменить пароль</span>
            <Icon name="go" className="go" />
          </Link>
        </li>
        {row('Выйти', () => void leave())}
        {row('Удалить аккаунт', () => void remove(me.owner))}
      </ul>
    </section>
  )
}

export const NoAccount = ({ title }: { title: string }) => (
  <Screen title={title} backTo="kolody">
    <div className="empty">
      <p>Для этого нужно войти в аккаунт.</p>
      <Link to="vhod" className="btn main">
        Войти
      </Link>
    </div>
  </Screen>
)
