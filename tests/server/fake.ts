import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import { account } from '../../supabase/functions/account/handler.ts'
import type { Address, Send } from '../../supabase/functions/_shared/push.ts'
import { answer } from '../../supabase/functions/_shared/rules.ts'
import { join } from '../../supabase/functions/join/handler.ts'
import { SERVER_KEY, SERVER_URL } from '../../src/server/config.ts'
import { startPg, type Pg, type Role } from './pg.ts'

/** Адрес и ключ те же, что в приложении, но наружу отсюда ничего не уходит. */
const URL_ = SERVER_URL
const KEY = SERVER_KEY
const SECRET = 'sb_secret_test'

interface Sent {
  method: string
  url: string
  headers: Record<string, string>
  body: Uint8Array | null
}
interface Reply {
  status: number
  body: unknown
  type?: string
}

const json = (status: number, body: unknown): Reply => ({ status, body })
const noUser = json(400, { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' })

/**
 * Учебный сервер для проверок: отвечает на те же адреса, что и Supabase, но живёт в памяти.
 * Внутри настоящий PostgreSQL с нашими таблицами и правилами и те же серверные функции.
 */
export class FakeServer {
  private passwords = new Map<string, { id: string; password: string }>()
  private access = new Map<string, string>()
  private refresh = new Map<string, string>()
  private signed = new Map<string, string>()
  /** Сервер «уснул» или пропал интернет. */
  down = false
  log: string[] = []
  /** Отправленные уведомления. */
  pushes: { to: Address; body: string; path: string }[] = []
  /** Как отвечает служба уведомлений. */
  pushReply: 'ok' | 'gone' | 'fail' = 'ok'
  readonly send: Send = async (to, what) => {
    if (this.pushReply === 'ok') this.pushes.push({ to, ...what })
    return this.pushReply
  }
  readonly admin: SupabaseClient
  private constructor(readonly db: Pg) {
    this.admin = this.client(SECRET)
  }
  static async start(): Promise<FakeServer> {
    return new FakeServer(await startPg())
  }

  /** Клиент Supabase, который разговаривает с этим сервером напрямую. */
  client(key = KEY): SupabaseClient {
    return createClient(URL_, key, { auth: { persistSession: false, autoRefreshToken: false }, db: { retry: false }, global: { fetch: this.fetch } })
  }

  fetch: typeof fetch = async (input, init) => {
    const req = new Request(input as RequestInfo, init)
    if (this.down) throw new TypeError('Failed to fetch')
    const bytes = new Uint8Array(await req.arrayBuffer())
    const r = await this.handle({ method: req.method, url: req.url, headers: Object.fromEntries(req.headers), body: bytes.length > 0 ? bytes : null })
    return new Response(r.status === 204 ? null : r.body instanceof Uint8Array ? (r.body as Uint8Array<ArrayBuffer>) : JSON.stringify(r.body), {
      status: r.status,
      headers: { 'content-type': r.type ?? 'application/json' },
    })
  }

  async addUser(email: string, password: string, name = 'Человек'): Promise<string> {
    const { data, error } = await this.admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name } })
    if (error) throw error
    return data.user.id
  }

  /** Как «Выйти везде»: старые пропуска больше не действуют. */
  private endSessions(uid: string) {
    for (const map of [this.access, this.refresh]) for (const [t, id] of map) if (id === uid) map.delete(t)
  }

  private session(uid: string, email: string) {
    const part = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url')
    const exp = Math.floor(Date.now() / 1000) + 3600
    const token = `${part({ alg: 'ES256', typ: 'JWT' })}.${part({ sub: uid, role: 'authenticated', exp, jti: randomUUID() })}.${part({ s: 1 })}`
    const again = randomUUID()
    this.access.set(token, uid)
    this.refresh.set(again, uid)
    return { access_token: token, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: again, user: this.user(uid, email) }
  }
  private user = (id: string, email: string) => ({ id, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() })
  private emailOf = (id: string) => [...this.passwords].find(([, u]) => u.id === id)?.[0]

  async handle(q: Sent): Promise<Reply> {
    const url = new URL(q.url)
    const path = url.pathname
    const token = q.headers.authorization?.replace(/^Bearer /, '') ?? ''
    const secret = q.headers.apikey === SECRET
    const uid = this.access.get(token) ?? null
    const role: Role = secret ? 'service_role' : uid ? 'authenticated' : 'anon'
    this.log.push(`${q.method} ${path}`)
    if (q.headers.apikey !== SECRET && q.headers.apikey !== KEY && !path.includes('/object/sign/')) return json(401, { message: 'No API key' })
    if (!secret && !uid && token && token !== KEY && !path.startsWith('/auth/v1/token')) return json(401, { code: 'PGRST303', message: 'JWT expired' })
    const text = q.body ? new TextDecoder().decode(q.body) : ''
    const body = () => (text ? JSON.parse(text) : {})
    try {
      if (path.startsWith('/auth/v1/')) return await this.auth(q.method, path.slice(9), url, body, uid, secret)
      if (path.startsWith('/rest/v1/')) return await this.rest(q, path.slice(9), url, body, role, uid)
      if (path.startsWith('/storage/v1/')) return await this.storage(q, decodeURIComponent(path.slice(12)), url, body, role, uid)
      if (path.startsWith('/functions/v1/')) return await this.functions(path.slice(14), body(), q, uid)
    } catch (e) {
      const code = (e as { code?: string }).code
      if (code) return json(code === '42501' ? (role === 'anon' ? 401 : 403) : code === '23505' ? 409 : 400, { code, message: (e as Error).message, statusCode: '403', error: 'Unauthorized' })
      throw e
    }
    return json(404, { message: 'not found' })
  }

  private async auth(method: string, path: string, url: URL, body: () => unknown, uid: string | null, secret: boolean): Promise<Reply> {
    if (path === 'token') {
      const b = body() as { email?: string; password?: string; refresh_token?: string }
      if (url.searchParams.get('grant_type') === 'password') {
        const u = this.passwords.get(b.email?.toLowerCase() ?? '')
        return u && u.password === b.password ? json(200, this.session(u.id, b.email!)) : noUser
      }
      const id = this.refresh.get(b.refresh_token ?? '')
      if (!id) return json(400, { code: 'refresh_token_not_found', error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' })
      this.refresh.delete(b.refresh_token!)
      return json(200, this.session(id, this.emailOf(id)!))
    }
    if (path === 'signup') return json(422, { code: 'signup_disabled', error_code: 'signup_disabled', msg: 'Signups not allowed for this instance' })
    if (path === 'logout') {
      if (uid) this.endSessions(uid)
      return { status: 204, body: null }
    }
    if (path === 'user') return uid ? json(200, this.user(uid, this.emailOf(uid)!)) : json(401, { code: 'no_authorization', msg: 'no' })
    if (!path.startsWith('admin/users') || !secret) return json(403, { code: 'not_admin', msg: 'User not allowed' })
    const id = path.split('/')[2]
    if (method === 'POST') {
      const b = body() as { email: string; password: string; user_metadata: object }
      if (this.passwords.has(b.email)) return json(422, { code: 'email_exists', error_code: 'email_exists', msg: 'exists' })
      const row = await this.db.pg.query<{ id: string }>(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`, [b.email, b.user_metadata])
      this.passwords.set(b.email, { id: row.rows[0]!.id, password: b.password })
      return json(200, this.user(row.rows[0]!.id, b.email))
    }
    const email = this.emailOf(id!)
    if (!email) return json(404, { code: 'user_not_found', msg: 'User not found' })
    if (method === 'PUT') {
      this.passwords.get(email)!.password = (body() as { password: string }).password
      this.endSessions(id!)
    }
    if (method === 'DELETE') {
      await this.db.pg.query(`delete from auth.users where id = $1`, [id])
      this.passwords.delete(email)
      this.endSessions(id!)
    }
    return json(200, this.user(id!, email))
  }

  private async rest(q: Sent, table: string, url: URL, body: () => unknown, role: Role, uid: string | null): Promise<Reply> {
    if (table.startsWith('rpc/')) {
      const args = body() as Record<string, unknown>
      const names = Object.keys(args)
      const rows = await this.db.as<{ r: unknown }>(role, uid, `select public.${table.slice(4)}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as r`, Object.values(args))
      return json(200, rows[0]!.r)
    }
    const params: unknown[] = []
    const where: string[] = []
    const OPS: Record<string, string> = { eq: '=', gt: '>' }
    for (const [k, v] of url.searchParams) {
      if (['select', 'order', 'limit', 'on_conflict', 'columns'].includes(k)) continue
      const [op, ...rest] = v.split('.')
      params.push(rest.join('.'))
      where.push(`${k} ${OPS[op!]!} $${params.length}`)
    }
    const filter = where.length > 0 ? ` where ${where.join(' and ')}` : ''
    const select = url.searchParams.get('select') ?? '*'
    const prefer = q.headers.prefer ?? ''
    const back = prefer.includes('return=representation') ? ` returning ${select}` : ''
    let sql = ''
    if (q.method === 'GET') {
      const order = url.searchParams.get('order')?.replace(/\.(asc|desc)/, ' $1')
      sql = `select ${select} from public.${table}${filter}${order ? ` order by ${order}` : ''} limit ${Math.min(1000, Number(url.searchParams.get('limit') ?? 1000))}`
    } else if (q.method === 'POST') {
      const list = [body()].flat() as Record<string, unknown>[]
      const cols = Object.keys(list[0]!)
      const conflict = url.searchParams.get('on_conflict')
      params.push(JSON.stringify(list))
      sql = `insert into public.${table} (${cols.join(', ')}) select ${cols.join(', ')} from jsonb_populate_recordset(null::public.${table}, $1::text::jsonb)`
      if (prefer.includes('merge-duplicates')) sql += ` on conflict (${conflict}) do update set ${cols.map((c) => `${c} = excluded.${c}`).join(', ')}`
      sql += back
    } else if (q.method === 'PATCH') {
      const set = Object.entries(body() as object).map(([k, v]) => {
        params.push(v)
        return `${k} = $${params.length}`
      })
      sql = `update public.${table} set ${set.join(', ')}${filter}${back}`
    } else if (q.method === 'DELETE') sql = `delete from public.${table}${filter}${back}`
    const rows = await this.db.as(role, uid, sql, params)
    if (q.method !== 'GET' && !back) return { status: 204, body: null }
    if (q.headers.accept?.includes('pgrst.object')) return rows.length === 1 ? json(200, rows[0]) : json(406, { code: 'PGRST116', message: 'not single' })
    return json(200, rows)
  }

  private async storage(q: Sent, path: string, url: URL, body: () => unknown, role: Role, uid: string | null): Promise<Reply> {
    const file = path.match(/^object\/(?:authenticated\/)?pictures\/(.+)$/)?.[1]
    const objects = <T>(sql: string, params: unknown[]) => this.db.as<T>(role, uid, sql, params)
    if (path === 'object/copy') {
      const b = body() as { sourceKey: string; destinationKey: string }
      const [src] = await objects<{ data: Uint8Array; mime: string }>(`select data, mime from storage.objects where name = $1`, [b.sourceKey])
      if (!src) return json(404, { statusCode: '404', error: 'not_found', message: 'Object not found' })
      await objects(`insert into storage.objects (bucket_id, name, data, mime) values ('pictures', $1, $2, $3)`, [b.destinationKey, src.data, src.mime])
      return json(200, { Key: b.destinationKey })
    }
    if (path === 'object/list/pictures') {
      const b = body() as { prefix: string; search?: string; limit?: number }
      const rows = await objects<{ name: string }>(`select name from storage.objects where name like $1 || '/%' order by name limit $2`, [b.prefix, b.limit ?? 100])
      return json(200, rows.map((r) => ({ name: r.name.slice(b.prefix.length + 1), id: r.name })).filter((r) => r.name.startsWith(b.search ?? '')))
    }
    if (path === 'object/sign/pictures') {
      const found = new Set((await objects<{ name: string }>(`select name from storage.objects`, [])).map((r) => r.name))
      return json(200, (body() as { paths: string[] }).paths.map((p) => {
        if (!found.has(p)) return { path: p, error: 'Either the object does not exist', signedURL: null }
        const t = randomUUID()
        this.signed.set(t, p)
        return { path: p, error: null, signedURL: `/object/sign/pictures/${p}?token=${t}` }
      }))
    }
    if (path.startsWith('object/sign/pictures/')) {
      const name = this.signed.get(url.searchParams.get('token') ?? '')
      const [row] = await this.db.as<{ data: Uint8Array; mime: string }>('service_role', null, `select data, mime from storage.objects where name = $1`, [name ?? ''])
      return row ? { status: 200, body: row.data, type: row.mime } : json(400, { error: 'InvalidJWT' })
    }
    if (path === 'object/pictures' && q.method === 'DELETE') {
      return json(200, await objects(`delete from storage.objects where name = any($1) returning name`, [(body() as { prefixes: string[] }).prefixes]))
    }
    if (file && (q.method === 'POST' || q.method === 'PUT')) {
      const again = q.headers['x-upsert'] === 'true' ? ' on conflict (bucket_id, name) do update set data = excluded.data, mime = excluded.mime' : ''
      await objects(`insert into storage.objects (bucket_id, name, data, mime) values ('pictures', $1, $2, $3)${again}`, [file, q.body, q.headers['content-type']])
      return json(200, { Key: file, Id: file })
    }
    if (file && q.method === 'GET') {
      const [row] = await objects<{ data: Uint8Array; mime: string }>(`select data, mime from storage.objects where name = $1`, [file])
      return row ? { status: 200, body: row.data, type: row.mime } : json(400, { statusCode: '404', error: 'not_found', message: 'Object not found' })
    }
    return json(404, { message: path })
  }

  private async functions(name: string, body: Record<string, unknown>, q: Sent, uid: string | null): Promise<Reply> {
    let r: Response
    if (name === 'join') r = await answer(() => join(this.admin, q.headers['x-forwarded-for'] ?? '10.0.0.1', body))
    else if (!uid) return json(401, { code: 'UNAUTHORIZED_NO_AUTH_HEADER', message: 'Missing authorization header' })
    else {
      const knows = async (email: string, password: string) => this.passwords.get(email)?.password === password
      r = await answer(() => account({ admin: this.admin, uid, knows, send: this.send }, body))
    }
    return json(r.status, await r.json())
  }
}
