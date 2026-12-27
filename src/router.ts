import { useSyncExternalStore } from 'react'

/** Адреса через #: на GitHub Pages обновление страницы не даёт ошибку 404. */

export interface Route {
  path: string[]
  query: URLSearchParams
  /** Полный адрес после #. */
  full: string
}

/** Адрес открытого экрана. */
export const snapshot = () => window.location.hash.replace(/^#\/?/, '')

/** Пройденные экраны: чтобы «назад» не выкинуло из приложения. */
const trail: string[] = [snapshot()]
let replacing = false

window.addEventListener('hashchange', () => {
  const now = snapshot()
  if (replacing) trail[trail.length - 1] = now
  else if (trail.at(-2) === now) trail.pop()
  else trail.push(now)
  replacing = false
})

const subscribe = (f: () => void) => {
  window.addEventListener('hashchange', f)
  return () => window.removeEventListener('hashchange', f)
}

export function useRoute(): Route {
  const full = useSyncExternalStore(subscribe, snapshot)
  const [path = '', query = ''] = full.split('?')
  return { path: path.split('/').filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(query), full }
}

export function go(to: string, replace = false): void {
  if (snapshot() === to) return
  if (replace) {
    replacing = true
    window.location.replace(`#/${to}`)
  } else window.location.hash = `/${to}`
}

export function back(fallback = ''): void {
  if (trail.length > 1) window.history.back()
  else go(fallback, true)
}

/** Вернуться именно на этот экран, даже если пришли не с него. */
export function returnTo(to: string): void {
  if (trail.at(-2) === to) window.history.back()
  else go(to, true)
}
