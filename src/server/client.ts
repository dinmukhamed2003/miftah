import type { SupabaseClient } from '@supabase/supabase-js'
import { SERVER_KEY, SERVER_URL } from './config.ts'

const SESSION = 'miftah.session'
let loading: Promise<SupabaseClient> | null = null

/** Библиотека Supabase грузится, только когда нужен сервер: приложение открывается без неё. */
export const server = (): Promise<SupabaseClient> =>
  (loading ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(SERVER_URL, SERVER_KEY, { auth: { storageKey: SESSION, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }, db: { retry: false } }),
  ))

/** Забыть вход, даже если сервер сейчас не отвечает. */
export async function dropSession(): Promise<void> {
  // Без связи сервер об этом не узнает, но на телефоне вход всё равно забываем
  await (await server()).auth.signOut({ scope: 'local' }).catch(() => null)
  localStorage.removeItem(SESSION)
}
