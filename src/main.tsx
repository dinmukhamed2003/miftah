import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { dropForgotten } from './db/base.ts'
import { db } from './db/schema.ts'
import './styles/fonts.css'
import './styles/app.css'

const root = createRoot(document.getElementById('root')!)

// Пробная колода появляется после первого входа, см. server/live.ts
dropForgotten()
  .then(() => db.open())
  .then(() => {
    // Просим телефон не удалять слова при нехватке места
    void navigator.storage?.persist?.().catch(() => false)
    root.render(<App />)
  })
  .catch((e: unknown) => {
    console.error(e)
    root.render(
      <div className="app">
        <div className="body">
          <div className="note bad">
            <p>
              <b>Не удалось открыть слова на этом устройстве.</b>
            </p>
            <p>Возможно, браузер открыт в режиме инкогнито или на телефоне закончилось место. Закройте приложение и откройте снова.</p>
          </div>
        </div>
      </div>,
    )
  })
