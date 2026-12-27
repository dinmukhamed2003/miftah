import { useEffect, useState } from 'react'
import { isAndroid } from '../hooks.ts'
import { Icon } from './Icon.tsx'
import { Segments } from './ui.tsx'

interface InstallEvent extends Event {
  prompt: () => Promise<void>
}

let saved: InstallEvent | null = null
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  saved = e as InstallEvent
  window.dispatchEvent(new Event('miftah-can-install'))
})

/** Как поставить приложение на экран телефона. */
export function InstallSteps() {
  const [phone, setPhone] = useState<'iphone' | 'android'>(isAndroid() ? 'android' : 'iphone')
  const [prompt, setPrompt] = useState(saved)
  useEffect(() => {
    const f = () => setPrompt(saved)
    window.addEventListener('miftah-can-install', f)
    return () => window.removeEventListener('miftah-can-install', f)
  }, [])
  return (
    <div className="fields">
      <Segments label="Телефон" value={phone} options={[{ value: 'iphone', label: 'Айфон' }, { value: 'android', label: 'Android' }]} onChange={setPhone} />
      {phone === 'iphone' ? (
        <ol className="steps">
          <li>
            <div>
              Откройте эту страницу в Safari и нажмите «Поделиться». Если кнопки не видно, она спрятана под тремя точками.
              <br />
              <span className="pic"><Icon name="share" /> Поделиться</span>
            </div>
          </li>
          <li>
            <div>
              Пролистайте список вниз и выберите:
              <br />
              <span className="pic">На экран «Домой» <Icon name="addHome" /></span>
            </div>
          </li>
          <li>
            <div>
              Нажмите «Добавить» справа вверху. Если есть переключатель «Открывать как веб-приложение», оставьте его включённым.
              <br />
              <span className="pic">Добавить</span>
            </div>
          </li>
        </ol>
      ) : (
        <>
          {prompt && (
            <button className="btn main wide" onClick={() => void prompt.prompt()}>
              Установить
            </button>
          )}
          <ol className="steps">
            <li>
              <div>
                Откройте эту страницу в Chrome и нажмите три точки справа вверху.
                <br />
                <span className="pic"><Icon name="menu" /> Меню</span>
              </div>
            </li>
            <li>
              <div>
                Выберите «Добавить на главный экран» или «Установить приложение».
                <br />
                <span className="pic"><Icon name="addHome" /> На главный экран</span>
              </div>
            </li>
            <li>
              <div>Нажмите «Установить».</div>
            </li>
          </ol>
        </>
      )}
    </div>
  )
}
