import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** То, что в Supabase есть с самого начала: роли, вход и хранилище файлов. Только нужное нашим правилам. */
const SUPABASE = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(), email text unique, raw_user_meta_data jsonb default '{}', created_at timestamptz default now()
);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role;
create schema storage;
create table storage.buckets (id text primary key, name text not null unique, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets, name text, owner_id text, data bytea, mime text, unique (bucket_id, name)
);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1 : array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.objects, storage.buckets to anon, authenticated, service_role;
`

export type Role = 'anon' | 'authenticated' | 'service_role'
export type Pg = Awaited<ReturnType<typeof startPg>>

/** Настоящий PostgreSQL в памяти с теми же файлами таблиц и правил, что уходят на сервер. */
export async function startPg() {
  const pg = await PGlite.create()
  await pg.exec(SUPABASE)
  const dir = join(import.meta.dirname, '../../supabase/migrations')
  for (const f of readdirSync(dir).sort()) await pg.exec(readFileSync(join(dir, f), 'utf8'))

  /** Запрос от чужого имени, как это делает Supabase: роль и человек из пропуска. */
  const as = async <T = Record<string, unknown>>(role: Role, uid: string | null, sql: string, params: unknown[] = []): Promise<T[]> =>
    pg.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(uid ? { sub: uid, role } : {})])
      await tx.exec(`set local role ${role}`)
      const r = await tx.query<T>(sql, params)
      // Для изменений без returning важно, сколько строк задето
      return r.fields.length > 0 ? r.rows : (Array.from({ length: r.affectedRows ?? 0 }, () => ({})) as T[])
    })
  const addUser = async (email: string, name = ''): Promise<string> =>
    (await pg.query<{ id: string }>(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`, [email, { name }])).rows[0]!.id
  return { pg, as, addUser }
}
