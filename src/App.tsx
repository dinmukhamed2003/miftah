import { useRegisterSW } from 'virtual:pwa-register/react'
import { DialogHost } from './components/dialogs.tsx'
import { HarakatBar } from './components/Harakat.tsx'
import { Icon, type IconName } from './components/Icon.tsx'
import { Link } from './components/ui.tsx'
import { useKeyboard, useLook, useSettings } from './hooks.ts'
import { useRoute, type Route } from './router.ts'
import type { Settings } from './db/settings.ts'
import { AddScreen } from './screens/Add.tsx'
import { CardsScreen } from './screens/Cards.tsx'
import { DeckScreen, DecksScreen, FolderScreen } from './screens/Decks.tsx'
import { ExcelScreen } from './screens/Excel.tsx'
import { HelpScreen } from './screens/Help.tsx'
import { HomeScreen } from './screens/Home.tsx'
import { PlacesScreen } from './screens/Places.tsx'
import { SearchScreen } from './screens/Search.tsx'
import { SettingsScreen } from './screens/Settings.tsx'
import { SoonScreen } from './screens/Soon.tsx'
import { WelcomeScreen } from './screens/Welcome.tsx'
import { WordScreen } from './screens/WordForm.tsx'

const TABS: { to: string; title: string; icon: IconName }[] = [
  { to: '', title: 'Главная', icon: 'home' },
  { to: 'kolody', title: 'Колоды', icon: 'decks' },
  { to: 'dobavit', title: 'Добавить', icon: 'plus' },
  { to: 'praktika', title: 'Практика', icon: 'practice' },
  { to: 'progress', title: 'Прогресс', icon: 'progress' },
]

function pick(route: Route, s: Settings) {
  const [name = '', id = ''] = route.path
  switch (name) {
    case 'kolody': return <DecksScreen />
    case 'papka': return <FolderScreen key={id} id={id} />
    case 'koloda': return <DeckScreen key={id} id={id} />
    case 'dobavit': return <AddScreen />
    case 'slovo': return <WordScreen key={route.full} id={id === 'novoe' ? null : id} deckId={route.query.get('koloda')} />
    case 'excel': return <ExcelScreen />
    case 'otmetit': return <PlacesScreen />
    case 'karty': return <CardsScreen key={route.full} address={route.full} query={route.query} settings={s} />
    case 'poisk': return <SearchScreen />
    case 'nastroyki': return <SettingsScreen settings={s} />
    case 'pomosch': return <HelpScreen />
    case 'praktika': return <SoonScreen title="Практика" text="Спринт, «Переведи предложение», «Своё предложение» и «Ошибки дня» появятся на этапе 3." />
    case 'progress': return <SoonScreen title="Прогресс" text="Рост слов, график за 30 дней и дни подряд появятся на этапе 3." />
    default: return <HomeScreen settings={s} />
  }
}

export function App() {
  const settings = useSettings()
  const route = useRoute()
  const arabicField = useKeyboard(route.full)
  useLook(settings)
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW()

  if (!settings) return <div className="app" />
  if (!settings.welcomed) return <div className="app"><WelcomeScreen /></div>

  const here = route.path[0] ?? ''
  const tab = TABS.find((t) => t.to === here)
  return (
    <div className="app">
      {needRefresh && here !== 'karty' && here !== 'slovo' && here !== 'excel' && (
        <div className="update">
          Доступно обновление
          <button className="btn" onClick={() => void updateServiceWorker(true)}>
            Обновить
          </button>
        </div>
      )}
      {pick(route, settings)}
      {arabicField && <HarakatBar />}
      {tab && (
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
