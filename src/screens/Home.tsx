import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { saveBackup } from '../backupFile.ts'
import { Icon, KeyIcon } from '../components/Icon.tsx'
import { Bar, Link } from '../components/ui.tsx'
import { db } from '../db/schema.ts'
import { saveSetting, type Settings } from '../db/settings.ts'
import { cardsUrl, currentGoal } from '../study.ts'

const MONTH = 30 * 24 * 60 * 60 * 1000

export function HomeScreen({ settings }: { settings: Settings }) {
  const data = useLiveQuery(async () => {
    const progress = (await db.progress.toArray()).filter((p) => !p.deleted)
    return { goal: await currentGoal(settings), fresh: progress.filter((p) => p.startedAt === null).length }
  }, [settings])
  const [openedAt] = useState(() => Date.now())

  const goal = data?.goal
  const partCount = goal?.view?.parts.length ?? 0
  // УЧИТЬ открывает часть, до которой дошли
  const learn = goal?.view && goal.part ? cardsUrl({ kind: 'part', id: goal.view.deck.id, part: goal.part.number }) : null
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
          <div className="today">
            <h2>Сегодня</h2>
            <p>{data ? `0 повторить · ${Math.min(settings.newPerDay, data.fresh)} новых` : '\u00A0'}</p>
          </div>
          {learn ? (
            <Link to={learn} className="btn gold learn">
              <KeyIcon /> УЧИТЬ
            </Link>
          ) : (
            data && (
              <Link to="dobavit" className="btn gold learn">
                <Icon name="plus" /> Добавить слова
              </Link>
            )
          )}
        </div>
        <div style={{ padding: '22px var(--side) 28px' }}>
          {goal?.view && goal.part && learn && (
            <section className="block">
              <h2>Продолжить</h2>
              <Link to={learn} className="sheet continue">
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
