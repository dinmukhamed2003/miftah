import type { SupabaseClient } from '@supabase/supabase-js'

// deno-lint-ignore no-explicit-any
export type Admin = SupabaseClient<any, any, any>

/** Отказ с понятным человеку текстом. Всё остальное: ошибка сервера, подробности остаются в его журнале. */
export class Refusal extends Error {
  status: number
  constructor(status: number, text: string) {
    super(text)
    this.status = status
  }
}

export async function answer(work: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json(await work())
  } catch (e) {
    if (e instanceof Refusal) return Response.json({ error: e.message }, { status: e.status })
    console.error(e)
    return Response.json({ error: 'На сервере что-то пошло не так. Попробуйте ещё раз.' }, { status: 500 })
  }
}

/** Достаёт данные или бросает ошибку базы. */
export function must<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message)
  if (r.data === null || r.data === undefined) throw new Error('Пустой ответ базы')
  return r.data
}

export async function limit(admin: Admin, key: string, perKey: number, total: number): Promise<void> {
  const ok = must<boolean | null>(await admin.rpc('attempt_allowed', { p_key: key, p_limit: perKey, p_total: total }))
  if (!ok) throw new Refusal(429, 'Слишком много попыток. Попробуйте через час.')
}

export const MIN_PASSWORD = 8

export function checkPassword(p: unknown): string {
  if (typeof p !== 'string' || p.length < MIN_PASSWORD) throw new Refusal(400, `Пароль слишком короткий: нужно не меньше ${MIN_PASSWORD} знаков.`)
  // Дальше 72 байт сервер входа пароль не различает
  if (new TextEncoder().encode(p).length > 72) throw new Refusal(400, 'Пароль слишком длинный.')
  return p
}
