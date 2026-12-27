import { useLiveQuery } from 'dexie-react-hooks'
import { useState, type ReactNode } from 'react'
import { saveBackup } from '../backupFile.ts'
import { Icon, KeyIcon } from '../components/Icon.tsx'
import { Bar, Link } from '../components/ui.tsx'
import { addExtra } from '../db/runs.ts'
import { saveSetting, type Settings } from '../db/settings.ts'
import { today } from '../rules/day.ts'
import { plural, wordsCount } from '../rules/names.ts'
import { go } from '../router.ts'
import { SyncSign } from './Account.tsx'
import { HOME_LESSON, homeState, type HomeState } from '../study.ts'

const MONTH = 30 * 24 * 60 * 60 * 1000

/** Одна большая кнопка: что делать прямо сейчас. */
function Learn({ state: { plan, goal, open, freshHere } }: { state: HomeState }) {
  const gold = (to: string, text: string, icon: ReactNode) => (
    <Link to={to} className="btn gold learn">
      {icon} {text}
    </Link>
  )
  if (open) return gold(HOME_LESSON, 'Продолжить урок', <KeyIcon />)
  if (!goal) return gold('dobavit', 'Добавить слова', <Icon name="plus" />)
  if (plan.done) {
    const more = async () => {
      await addExtra(today())
      go(HOME_LESSON)
    }
    return (
      <>
        <p className="ready">
          <Icon name="check" /> Готово
        </p>
        {!plan.overload && plan.freshLeft > 0 && (
          <button className="btn extra" onClick={() => void more()}>
            Ещё 5 слов
          </button>
        )}
      </>
    )
  }
  if (plan.repeats > 0 || freshHere > 0) return gold(HOME_LESSON, 'УЧИТЬ', <KeyIcon />)
  return (
    <>
      <p className="over">Выбранная колода закончилась.</p>
      {gold('kolody', 'Выбрать следующую', <Icon name="decks" />)}
    </>
  )
}

export function HomeScreen({ settings }: { settings: Settings }) {
  const data = useLiveQuery(() => homeState(settings), [settings])
  const [openedAt] = useState(() => Date.now())

  const goal = data?.goal
  const plan = data?.plan
  const partCount = goal?.view.parts.length ?? 0
  const needBackup =
    settings.firstUseAt > 0 &&
    openedAt - Math.max(settings.lastBackupAt ?? settings.firstUseAt, settings.backupAskedAt ?? 0) > MONTH

  return (
    <section className="screen">
      <div className="body" style={{ padding: 0 }}>
        <div className="home-top">
          <div className="home-title">
            <h1 className="name">
              <span className="title-ar" lang="ar" dir="rtl" style={{ textAlign: 'left' }}>مِفْتَاحُ اللِّسَانِ</span>
              <span className="title-ru">Мифтах аль-Лисан</span>
            </h1>
            <Link to="poisk" className="icon-btn" aria-label="Поиск" style={{ color: 'inherit' }}>
              <Icon name="search" />
            </Link>
            <Link to="nastroyki" className="icon-btn" aria-label="Настройки" style={{ color: 'inherit' }}>
              <Icon name="gear" />
            </Link>
          </div>
          <SyncSign />
          <div className="today">
            <h2>Сегодня</h2>
            <p>{!plan ? '\u00A0' : plan.done ? `Выучено: ${wordsCount(plan.learnedToday)}` : `${plan.repeats} повторить · ${plural(plan.fresh, 'новое', 'новых', 'новых')}`}</p>
          </div>
          {data && <Learn state={data} />}
          {!!data?.streak && (
            <p className="fire">
              <span aria-hidden="true">🔥</span> {plural(data.streak, 'день', 'дня', 'дней')} подряд
            </p>
          )}
        </div>
        <div style={{ padding: '22px var(--side) 28px' }}>
          {plan?.overload && (
            <p className="note">Сначала повторим накопившееся, поэтому новых слов сегодня нет.{plan.done && ' Остальные повторения придут завтра.'}</p>
          )}
          {goal?.part && (
            <section className="block">
              <h2>Продолжить</h2>
              <Link to={`koloda/${goal.view.deck.id}`} className="sheet continue">
                <strong>
                  {goal.folder ? `${goal.folder.name}: ` : ''}
                  {goal.view.deck.name}
                </strong>
                <span className="muted">
                  {partCount > 1 ? `часть ${goal.part.number} из ${partCount}` : 'вся колода'}
                </span>
                <Bar value={goal.view.started} total={goal.view.words.length} />
              </Link>
            </section>
          )}
          {!!data?.hard && (
            <ul className="list block">
              <li>
                <Link to="trudnye" className="item">
                  <Icon name="alert" />
                  <span className="t">Трудные слова: {data.hard}</span>
                  <Icon name="go" className="go" />
                </Link>
              </li>
            </ul>
          )}
          {needBackup && (
            <section className="block note">
              <p>Давно не было копии слов. Сохраните её, чтобы ничего не потерять, если с телефоном что-то случится.</p>
              <div className="row" style={{ marginTop: 12 }}>
                <button className="btn main" onClick={() => void saveBackup()}>
                  Сохранить копию
                </button>
                <button className="btn" onClick={() => void saveSetting('backupAskedAt', Date.now())}>
                  Позже
                </button>
              </div>
            </section>
          )}
        </div>
      </div>
    </section>
  )
}
