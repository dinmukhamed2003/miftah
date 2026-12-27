import { useState } from 'react'
import { InstallSteps } from '../components/Install.tsx'
import { saveSetting } from '../db/settings.ts'
import { setNewPerDay } from '../db/store.ts'
import { isInstalled } from '../hooks.ts'
import { PerDay } from './Settings.tsx'

export function WelcomeScreen() {
  const [step, setStep] = useState<'install' | 'day'>(isInstalled() ? 'day' : 'install')
  const [perDay, setPerDay] = useState(10)
  const finish = async () => {
    await setNewPerDay(perDay)
    await saveSetting('welcomed', true)
  }
  return (
    <section className="screen">
      <div className="body" style={{ paddingTop: 'calc(var(--top) + 20px)' }}>
        <h1 style={{ textAlign: 'center', marginBottom: 22 }}>
          <span className="welcome-title" lang="ar" dir="rtl" style={{ display: 'block', fontWeight: 400 }}>
            مِفْتَاحُ اللِّسَانِ
          </span>
          <span className="muted" style={{ fontSize: '1rem', fontWeight: 400 }}>Мифтах аль-Лисан</span>
        </h1>
        {step === 'install' ? (
          <>
            <h2 style={{ fontSize: '1.25rem', marginBottom: 6 }}>Сначала поставьте значок на экран</h2>
            <p style={{ marginBottom: 18 }}>
              Потом открывайте Мифтах со значка и добавляйте слова уже там: у браузера и у значка слова хранятся отдельно. Без значка не будет и напоминаний.
            </p>
            <InstallSteps />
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
        {step === 'install' ? (
          <button className="btn" onClick={() => setStep('day')}>
            Продолжить в браузере
          </button>
        ) : (
          <button className="btn main" onClick={() => void finish()}>
            Начать
          </button>
        )}
      </footer>
    </section>
  )
}
