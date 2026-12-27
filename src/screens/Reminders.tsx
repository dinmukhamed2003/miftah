import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { toast } from '../components/dialogs.tsx'
import { Link, Screen, Segments } from '../components/ui.tsx'
import { saveSetting, type Settings } from '../db/settings.ts'
import { isAndroid } from '../hooks.ts'
import { plural, wordsCount } from '../rules/names.ts'
import { SHORT_LESSON, type ReminderTimes } from '../rules/reminders.ts'
import { sendTest, turnOff, turnOn, useReminderState } from '../server/reminders.ts'
import { textOf } from '../server/trouble.ts'
import { HOME_LESSON, homeState, SHORT_RUN } from '../study.ts'

const DAYS = [['Пн', 'Понедельник'], ['Вт', 'Вторник'], ['Ср', 'Среда'], ['Чт', 'Четверг'], ['Пт', 'Пятница'], ['Сб', 'Суббота'], ['Вс', 'Воскресенье']] as const

function Time({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="time"
        className="input"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          if (e.target.value) onChange(e.target.value)
        }}
        onBlur={() => setText(value)}
      />
    </label>
  )
}

export function TimeFields({ value, onChange }: { value: ReminderTimes; onChange: (v: ReminderTimes) => void }) {
  const flip = (day: number) => {
    const days = value.days.includes(day) ? value.days.filter((d) => d !== day) : [...value.days, day].sort()
    // Хотя бы один день остаётся: совсем выключить можно кнопкой
    if (days.length > 0) onChange({ ...value, days })
  }
  return (
    <>
      <div className="times">
        <Time label="Утром" value={value.morning} onChange={(morning) => onChange({ ...value, morning })} />
        <Time label="Вечером" value={value.evening} onChange={(evening) => onChange({ ...value, evening })} />
      </div>
      <div className="field">
        <span>Дни недели</span>
        <div className="seg days" role="group" aria-label="Дни недели">
          {DAYS.map(([short, full], i) => (
            <button key={full} type="button" aria-label={full} aria-pressed={value.days.includes(i + 1)} onClick={() => flip(i + 1)}>
              {short}
            </button>
          ))}
        </div>
      </div>
    </>
  )
}

const WHY = {
  account: 'Сначала войдите в аккаунт: напоминания присылает сервер.',
  install: 'На айфоне напоминания приходят, только если Мифтах открыт со значка на экране. Поставьте значок и включите их там.',
  old: 'Этот телефон или браузер не умеет получать напоминания. На айфоне нужна iOS 16.4 или новее.',
  denied: '',
}

/** Кнопка разрешения или объяснение, почему напоминания включить нельзя. */
export function ReminderSwitch({ first = false }: { first?: boolean }) {
  const state = useReminderState()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const act = async (work: () => Promise<void>, done?: string) => {
    setBusy(true)
    setError('')
    try {
      await work()
      if (done) toast(done)
    } catch (e) {
      setError(textOf(e))
    }
    setBusy(false)
  }
  if (!state) return null
  const problem = error && (
    <p className="error" role="alert">
      {error}
    </p>
  )
  if (state === 'denied') {
    return (
      <p className="note">
        Уведомления для Мифтаха запрещены в телефоне.{' '}
        {isAndroid()
          ? 'Нажмите и держите значок Мифтаха, выберите «О приложении» → «Уведомления» и разрешите их.'
          : 'Откройте «Настройки» айфона → «Уведомления» → «Мифтах» и включите «Допуск уведомлений».'}
      </p>
    )
  }
  if (state !== 'on' && state !== 'off') {
    return (
      <p className="note">
        {WHY[state]} {state === 'install' && !first && <Link to="pomosch" className="link">Как поставить значок</Link>}
      </p>
    )
  }
  if (first) {
    return (
      <>
        {state === 'on' ? (
          <p className="ready-line">Напоминания включены</p>
        ) : (
          <button className="btn wide" disabled={busy} onClick={() => void act(turnOn)}>
            {busy ? 'Включаем…' : 'Разрешить уведомления'}
          </button>
        )}
        {problem}
      </>
    )
  }
  return (
    <>
      <div className="field">
        <span>На этом телефоне</span>
        <Segments
          label="Напоминания на этом телефоне"
          value={state}
          options={[{ value: 'on', label: 'Включены' }, { value: 'off', label: 'Выключены' }]}
          onChange={(v) => v !== state && !busy && void act(v === 'on' ? turnOn : turnOff)}
        />
      </div>
      {state === 'on' && (
        <button className="btn wide" disabled={busy} onClick={() => void act(sendTest, 'Отправили. Сейчас придёт уведомление')}>
          Прислать пробное
        </button>
      )}
      {problem}
    </>
  )
}

export const RemindersBlock = ({ settings }: { settings: Settings }) => (
  <section className="block">
    <h2>Напоминания</h2>
    <div className="sheet fields">
      <ReminderSwitch />
      <TimeFields value={settings.reminders} onChange={(v) => void saveSetting('reminders', v)} />
    </div>
  </section>
)

/** Сюда ведёт «Давайте вернёмся с 5 слов». */
export function ReturnScreen({ settings }: { settings: Settings }) {
  const home = useLiveQuery(() => homeState(settings), [settings])
  if (!home) return <Screen title="" backTo="">{null}</Screen>
  const { plan, freshHere } = home
  const repeats = Math.min(SHORT_LESSON, plan.repeats)
  const fresh = Math.min(SHORT_LESSON, plan.fresh, freshHere)
  const what = repeats > 0 ? `${wordsCount(repeats)} на повторение` : plural(fresh, 'новое слово', 'новых слова', 'новых слов')
  return (
    <Screen title="Давайте вернёмся" backTo="">
      {repeats + fresh === 0 ? (
        <p>Сейчас повторять и учить нечего.</p>
      ) : (
        <>
          <p style={{ marginBottom: 18 }}>Перерыв это не страшно. Начните с короткого урока или сразу возьмите обычный.</p>
          <div className="stack">
            <Link to={SHORT_RUN} className="btn main wide">
              Короткий: {what}
            </Link>
            <Link to={HOME_LESSON} className="btn wide">
              Обычный урок
            </Link>
          </div>
        </>
      )}
    </Screen>
  )
}
