import { cleanCode } from '../_shared/code.ts'
import { checkPassword, limit, must, Refusal, type Admin } from '../_shared/rules.ts'

/** Адрес нужен только для счёта попыток. Храним отпечаток, а не сам адрес, и не дольше суток. */
async function fingerprint(ip: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`miftah ${ip}`))
  return Array.from(new Uint8Array(hash).subarray(0, 12), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Новый аккаунт. Единственный путь, кроме сайта Supabase: сначала код приглашения, потом всё остальное. */
export async function join(admin: Admin, ip: string, body: Record<string, unknown>): Promise<{ ok: true }> {
  const key = `join:${await fingerprint(ip)}`
  await limit(admin, key, 10, 200)
  const code = cleanCode(body.code)
  const invite = must(await admin.from('invite').select('code').single())
  if (!code || code !== invite.code) throw new Refusal(403, 'Код приглашения не подходит. Проверьте его или спросите новый.')

  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name || name.length > 60) throw new Refusal(400, 'Напишите имя, не длиннее 60 знаков.')
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new Refusal(400, 'Проверьте почту: в ней ошибка.')
  const password = checkPassword(body.password)

  // Первый аккаунт становится владельцем, поэтому через приложение он не создаётся
  if (must(await admin.from('profiles').select('id').limit(1)).length === 0) throw new Refusal(409, 'Сначала свой аккаунт создаёт владелец.')

  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name } })
  if (error) {
    if (error.code === 'email_exists' || error.code === 'user_already_exists') throw new Refusal(409, 'Аккаунт с такой почтой уже есть. Войдите в него.')
    if (error.code === 'weak_password') throw new Refusal(400, 'Пароль слишком простой. Придумайте другой.')
    if (error.code === 'validation_failed' || error.code === 'email_address_invalid') throw new Refusal(400, 'Проверьте почту: в ней ошибка.')
    throw error
  }
  must(await admin.from('profiles').update({ name }).eq('id', data.user.id).select('id'))
  await admin.from('attempts').delete().eq('key', key)
  return { ok: true }
}
