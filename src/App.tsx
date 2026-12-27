import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState, type ReactNode } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { DialogHost } from './components/dialogs.tsx'
import { HarakatBar } from './components/Harakat.tsx'
import { Icon, type IconName } from './components/Icon.tsx'
import { Link } from './components/ui.tsx'
import { firstBaseTaken, readAccount } from './db/base.ts'
import { closeDays } from './db/runs.ts'
import { useKeyboard, useLook, useSettings, useToday } from './hooks.ts'
import { go, snapshot, useRoute, type Route } from './router.ts'
import { RETURN_PATH } from './rules/reminders.ts'
import type { Settings } from './db/settings.ts'
import { LoadingScreen, PasswordScreen, SignInScreen } from './screens/Account.tsx'
import { AddScreen } from './screens/Add.tsx'
import { DeckScreen, DecksScreen, FolderScreen } from './screens/Decks.tsx'
import { ExamScreen } from './screens/Exam.tsx'
import { ExcelScreen } from './screens/Excel.tsx'
import { FamilyScreen } from './screens/Family.tsx'
import { HelpScreen } from './screens/Help.tsx'
import { HomeScreen } from './screens/Home.tsx'
import { HardScreen, MistakesScreen, PausedScreen, StarredScreen } from './screens/Lists.tsx'
import { PlacesScreen } from './screens/Places.tsx'
import { PracticeScreen } from './screens/Practice.tsx'
import { ProgressScreen } from './screens/Progress.tsx'
import { RunScreen } from './screens/Run.tsx'
import { ReturnScreen } from './screens/Reminders.tsx'
import { SearchScreen } from './screens/Search.tsx'
import { OwnScreen, SentencesScreen } from './screens/Sentences.tsx'
import { SettingsScreen } from './screens/Settings.tsx'
import { CodePage, ShareScreen, TakeScreen } from './screens/Share.tsx'
import { SprintScreen } from './screens/Sprint.tsx'
import { WelcomeScreen } from './screens/Welcome.tsx'
import { WordScreen } from './screens/WordForm.tsx'
import { canOpen, startSync } from './server/live.ts'
import { kindOf } from './study.ts'

const TABS: { to: string; title: string; icon: IconName }[] = [
  { to: '', title: 'Главная', icon: 'home' },
  { to: 'kolody', title: 'Колоды', icon: 'decks' },
  { to: 'dobavit', title: 'Добавить', icon: 'plus' },
  { to: 'praktika', title: 'Практика', icon: 'practice' },
  { to: 'progress', title: 'Прогресс', icon: 'progress' },
]

/** Здесь не предлагаем обновиться: перезагрузка прервала бы дело. */
const BUSY = new Set(['slovo', 'excel', 'sprint', 'svoyo', 'vhod', 'parol', 'podelitsya', 'zabrat'])
const isBusy = (here: string) => BUSY.has(here) || kindOf(here) !== undefined

function pick(route: Route, s: Settings, day: string) {
  const [name = '', id = ''] = route.path
  if (kindOf(name)) {
    // Без адреса колод «Учить перед экзаменом» сначала спрашивает, что учить
    return name === 'ekzamen' && !route.query.toString() ? <ExamScreen /> : <RunScreen key={route.full} address={route.full} settings={s} />
  }
  switch (name) {
    case 'kolody': return <DecksScreen />
    case 'papka': return <FolderScreen key={id} id={id} />
    case 'koloda': return <DeckScreen key={id} id={id} />
    case 'dobavit': return <AddScreen />
    case 'slovo': return <WordScreen key={route.full} id={id === 'novoe' ? null : id} deckId={route.query.get('koloda')} />
    case 'excel': return <ExcelScreen />
    case 'otmetit': return <PlacesScreen />
    case 'poisk': return <SearchScreen />
    case 'nastroyki': return <SettingsScreen settings={s} />
    case 'pomosch': return <HelpScreen />
    case 'praktika': return <PracticeScreen day={day} />
    case 'sprint': return <SprintScreen settings={s} />
    case 'svoyo': return <OwnScreen key={id} id={id || null} />
    case 'predlozheniya': return <SentencesScreen />
    case 'oshibki-dnya': return <MistakesScreen day={day} />
    case 'trudnye': return <HardScreen />
    case 'vazhnye': return <StarredScreen />
    case 'otlozhennye': return <PausedScreen />
    case 'progress': return <ProgressScreen day={day} />
    case 'vhod': return <SignInScreen />
    case 'parol': return <PasswordScreen />
    case 'semya': return <FamilyScreen />
    case 'podelitsya': return <ShareScreen key={id} id={id} />
    case 'zabrat': return <TakeScreen />
    case 'kod': return <CodePage raw={id} />
    case RETURN_PATH: return <ReturnScreen settings={s} />
    default: return <HomeScreen key={day} settings={s} />
  }
}

const LATER = 'miftah.pozzhe'

/** Нажали на уведомление, а приложение уже открыто. Начатое дело не прерываем. */
function openFromReminder(e: MessageEvent): void {
  const to = (e.data as { miftah?: unknown } | null)?.miftah
  if (typeof to === 'string' && !isBusy(snapshot().split(/[/?]/)[0] ?? '')) go(to)
}


export function App() {
  const [account] = useState(readAccount)
  const [later, setLater] = useState(() => localStorage.getItem(LATER) !== null)
  const loaded = useLiveQuery(canOpen)
  const settings = useSettings()
  const route = useRoute()
  const arabicField = useKeyboard(route.full)
  useLook(settings)
  const day = useToday()
  useEffect(() => void closeDays(day).catch(console.error), [day])
  useEffect(startSync, [])
  useEffect(() => {
    navigator.serviceWorker?.addEventListener('message', openFromReminder)
    return () => navigator.serviceWorker?.removeEventListener('message', openFromReminder)
  }, [])
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW()

  const here = route.path[0] ?? ''
  const only = (screen: ReactNode) => (
    <div className="app">
      {screen}
      <DialogHost />
    </div>
  )
  // Ссылку с кодом колоды часто открывают в браузере, где никто не входил
  if (here === 'kod' && !account) return only(<CodePage raw={route.path[1] ?? ''} />)
  if (!settings || loaded === undefined) return <div className="app" />
  if (!account) {
    // Слова с прежних версий открываются и без входа: вдруг сейчас нет интернета
    const old = settings.welcomed && !firstBaseTaken()
    const skip = () => {
      localStorage.setItem(LATER, '1')
      setLater(true)
    }
    if (!old) return only(<WelcomeScreen account={null} />)
    if (!later && here !== 'vhod') return only(<SignInScreen onLater={skip} />)
  } else {
    if (account.mustChange) return only(<PasswordScreen forced />)
    if (!loaded) return only(<LoadingScreen />)
    if (!settings.welcomed) return only(<WelcomeScreen account={account} />)
  }

  const tab = TABS.find((t) => t.to === here)
  return (
    <div className="app">
      {needRefresh && !isBusy(here) && (
        <div className="update">
          Доступно обновление
          <button className="btn" onClick={() => void updateServiceWorker(true)}>
            Обновить
          </button>
        </div>
      )}
      {pick(route, settings, day)}
      {arabicField && <HarakatBar />}
      {/* По ссылке с кодом человек идёт дальше в «Колоды», меню ему нужно */}
      {(tab || here === 'kod') && (
        <nav className="nav" aria-label="Разделы">
          {TABS.map((t) => (
            <Link key={t.to} to={t.to} className={t.icon === 'plus' ? 'plus' : ''} aria-current={t === tab ? 'page' : undefined} aria-label={t.title}>
              <Icon name={t.icon} />
              {t.icon !== 'plus' && t.title}
            </Link>
          ))}
        </nav>
      )}
      <DialogHost />
    </div>
  )
}
