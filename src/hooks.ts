import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { db } from './db/schema.ts'
import { loadSettings, type Settings } from './db/settings.ts'
import { today } from './rules/day.ts'

export const useSettings = (): Settings | undefined => useLiveQuery(loadSettings)

/** Учебный день. Меняется сам, если приложение осталось открытым на ночь. */
export function useToday(): string {
  const [day, setDay] = useState(today)
  useEffect(() => {
    const check = () => setDay(today())
    const timer = setInterval(check, 60_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  return day
}

/** Тема и размер арабского текста. Тему запоминаем отдельно, чтобы экран не мигал при запуске. */
export function useLook(s: Settings | undefined): void {
  useEffect(() => {
    if (!s) return
    const root = document.documentElement
    root.dataset.theme = s.theme
    root.dataset.ar = s.arabicSize
    try {
      localStorage.setItem('miftah-theme', s.theme)
    } catch {
      // без этого приложение работает, просто мигнёт тема
    }
  }, [s?.theme, s?.arabicSize])
}

const isTextField = (el: Element | null): el is HTMLInputElement | HTMLTextAreaElement =>
  (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'file'].includes(el.type)) || el instanceof HTMLTextAreaElement

/**
 * Пока открыта клавиатура, приложение занимает только видимую часть экрана:
 * поэтому панель харакатов и кнопки стоят ровно над клавиатурой.
 * Возвращает true, когда курсор в арабском поле.
 */
export function useKeyboard(address: string): boolean {
  const [arabic, setArabic] = useState(false)
  useEffect(() => {
    const root = document.documentElement
    const vv = window.visualViewport
    const fit = () => {
      const el = document.activeElement
      const typing = isTextField(el) && !el.closest('dialog')
      // Размеры берём только во время ввода: после закрытия клавиатуры iOS иногда отдаёт старые
      if (typing && vv && window.innerHeight - vv.height > 80) {
        root.style.setProperty('--app-h', `${vv.height}px`)
        root.style.setProperty('--app-y', `${vv.offsetTop}px`)
        root.dataset.typing = ''
        requestAnimationFrame(() => el.scrollIntoView({ block: 'nearest' }))
      } else {
        root.style.removeProperty('--app-h')
        root.style.removeProperty('--app-y')
        delete root.dataset.typing
      }
    }
    const focus = () => {
      setArabic(isTextField(document.activeElement) && document.activeElement.hasAttribute('data-harakat'))
      fit()
    }
    // focusout срабатывает раньше, чем курсор попадёт в следующее поле
    const blur = () => requestAnimationFrame(focus)
    document.addEventListener('focusin', focus)
    document.addEventListener('focusout', blur)
    vv?.addEventListener('resize', fit)
    vv?.addEventListener('scroll', fit)
    return () => {
      document.removeEventListener('focusin', focus)
      document.removeEventListener('focusout', blur)
      vv?.removeEventListener('resize', fit)
      vv?.removeEventListener('scroll', fit)
    }
  }, [])
  // Экран сменился вместе с полем ввода: iOS об этом не сообщает
  useEffect(() => {
    if (!isTextField(document.activeElement)) document.dispatchEvent(new Event('focusout'))
  }, [address])
  return arabic
}

/** Адрес картинки слова для <img>. */
export function usePicture(id: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null)
  const picture = useLiveQuery(async () => (id ? ((await db.pictures.get(id)) ?? null) : null), [id])
  useEffect(() => {
    // Пустая картинка: запись с сервера уже пришла, а сам файл ещё качается
    if (!picture || picture.deleted || picture.data.byteLength === 0) {
      setUrl(null)
      return
    }
    const u = URL.createObjectURL(new Blob([picture.data], { type: picture.mime }))
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [picture])
  return url
}

export const isInstalled = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

export const isAndroid = () => /android/i.test(navigator.userAgent)
