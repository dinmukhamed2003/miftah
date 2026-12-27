import { useState } from 'react'
import { InstallSteps } from '../components/Install.tsx'
import type { Account } from '../db/base.ts'
import { saveSetting } from '../db/settings.ts'
import { USUAL_TIMES } from '../rules/reminders.ts'
import { setNewPerDay } from '../db/store.ts'
import { isInstalled } from '../hooks.ts'
import { SignInScreen } from './Account.tsx'
import { ReminderSwitch, TimeFields } from './Reminders.tsx'
import { PerDay } from './Settings.tsx'

/** Первый запуск: установка, вход, сколько слов в день, напоминания. После входа приложение открывается заново. */
export function WelcomeScreen({ account }: { account: Account | null }) {
  const [install, setInstall] = useState(!account && !isInstalled())
  const [perDay, setPerDay] = useState(10)
  const [times, setTimes] = useState(USUAL_TIMES)
  const [remind, setRemind] = useState(false)
  const finish = async () => {
    await setNewPerDay(perDay)
    await saveSetting('reminders', times)
    await saveSetting('welcomed', true)
  }
  if (!install && !account) return <SignInScreen />
  return (
    <section className="screen">
      <div className="body" style={{ paddingTop: 'calc(var(--top) + 20px)' }}>
        <h1 style={{ textAlign: 'center', marginBottom: 22 }}>
          <span className="welcome-title" lang="ar" dir="rtl" style={{ display: 'block', fontWeight: 400 }}>
            مِفْتَاحُ اللِّسَانِ
          </span>
          <span className="muted" style={{ fontSize: '1rem', fontWeight: 400 }}>Мифтах аль-Лисан</span>
        </h1>
        {install ? (
          <>
            <h2 style={{ fontSize: '1.25rem', marginBottom: 6 }}>Сначала поставьте значок на экран</h2>
            <p style={{ marginBottom: 18 }}>
              Потом откройте Мифтах со значка и войдите уже там: у браузера и у значка всё хранится отдельно. Без значка не будет и напоминаний.
            </p>
            <InstallSteps />
          </>
        ) : remind ? (
          <>
            <h2 style={{ fontSize: '1.25rem', marginBottom: 6 }}>Когда напоминать о занятиях?</h2>
            <p style={{ marginBottom: 18 }}>Утром придёт план на день, вечером напоминание, если план не выполнен.</p>
            <div className="fields">
              <TimeFields value={times} onChange={setTimes} />
              <ReminderSwitch first />
            </div>
          </>
        ) : (
          <>
            <h2 style={{ fontSize: '1.25rem', marginBottom: 6 }}>Сколько новых слов в день?</h2>
            <p style={{ marginBottom: 18 }}>Это число можно поменять в настройках.</p>
            <PerDay value={perDay} onChange={setPerDay} />
          </>
        )}
      </div>
      <footer className="foot">
        {install ? (
          <button className="btn" onClick={() => setInstall(false)}>
            Продолжить в браузере
          </button>
        ) : !remind ? (
          <button key="dalshe" className="btn main" onClick={() => setRemind(true)}>
            Дальше
          </button>
        ) : (
          <button key="nachat" className="btn main" onClick={() => void finish()}>
            Начать
          </button>
        )}
      </footer>
    </section>
  )
}
