-- Этап 4: аккаунты, копия данных на сервере, обмен колодами.
-- Правило для всего файла: доступ закрыт для всех, потом открывается ровно то, что нужно.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------- Люди ----------

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null default '' check (char_length(name) <= 60),
  is_owner boolean not null default false,
  -- Временный пароль от владельца: при следующем входе человек обязан придумать свой
  must_change_password boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index profiles_one_owner on public.profiles (is_owner) where is_owner;

alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select on public.profiles to authenticated;
-- Сделать себя владельцем нельзя: менять можно только имя
grant update (name) on public.profiles to authenticated;
grant select, insert, update, delete on public.profiles to service_role;

create policy "Свой профиль: читать" on public.profiles for select to authenticated
  using ((select auth.uid()) = id);
create policy "Свой профиль: менять имя" on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- Самый первый аккаунт это владелец. Его создают на сайте Supabase, остальных пускает только код приглашения
create function private.on_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name, is_owner)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'name', ''), 60), not exists (select 1 from public.profiles));
  return new;
end;
$$;
revoke execute on function private.on_new_user() from public, anon, authenticated;

create trigger on_new_user after insert on auth.users
  for each row execute function private.on_new_user();

-- ---------- Слова, прогресс и всё остальное ----------

-- Одна запись с телефона это одна строка. kind: из какого она ящика (слова, прогресс, предложения…)
create table public.records (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null check (kind in ('folders', 'decks', 'words', 'pictures', 'progress', 'answers', 'days', 'sentences', 'settings')),
  id text not null check (char_length(id) between 1 and 80),
  -- Когда запись вернули из копии. Более поздняя жизнь важнее любых прежних правок и удалений
  life bigint not null default 0,
  updated_at bigint not null,
  deleted smallint not null default 0 check (deleted in (0, 1)),
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 20000),
  -- Порядковый номер изменения: телефон просит «всё, что новее номера N»
  seq bigint not null default 0,
  primary key (user_id, kind, id)
);
create index records_by_seq on public.records (user_id, seq);

alter table public.records enable row level security;
revoke all on public.records from public, anon, authenticated;
grant select, insert, update, delete on public.records to authenticated, service_role;

create policy "Свои записи: читать" on public.records for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Свои записи: добавлять" on public.records for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Свои записи: менять" on public.records for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Свои записи: удалять" on public.records for delete to authenticated
  using ((select auth.uid()) = user_id);

create sequence private.records_seq;

-- Кто прав, если запись изменили на двух телефонах. То же правило стоит в приложении: src/rules/merge.ts
create function private.on_record() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  sticky constant boolean := new.kind not in ('days', 'pictures', 'settings');
begin
  -- Изменения одного человека идут по очереди: иначе телефон мог бы пропустить номер
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));
  -- Часы телефона могут спешить: дата из будущего побеждала бы всегда
  new.updated_at := least(new.updated_at, (extract(epoch from clock_timestamp()) * 1000)::bigint + 60000);
  if tg_op = 'UPDATE' then
    if new.life < old.life then return null; end if;
    if new.life = old.life then
      -- Удалённое не воскресает
      if sticky and old.deleted > new.deleted then return null; end if;
      if not (sticky and new.deleted > old.deleted) then
        if new.updated_at < old.updated_at then return null; end if;
        if new.updated_at = old.updated_at and new.deleted = old.deleted and new.data = old.data then return null; end if;
      end if;
    end if;
  end if;
  new.seq := nextval('private.records_seq');
  return new;
end;
$$;
revoke execute on function private.on_record() from public, anon, authenticated;

create trigger on_record before insert or update on public.records
  for each row execute function private.on_record();

-- ---------- Поделиться колодой ----------

create table public.shares (
  code text primary key check (code ~ '^[2-9A-HJ-NP-Z]{12}$'),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  deck_id text not null check (char_length(deck_id) <= 80),
  name text not null check (char_length(name) <= 200),
  words integer not null check (words > 0),
  data jsonb not null check (pg_column_size(data) < 3000000),
  created_at timestamptz not null default now()
);
create index shares_by_user on public.shares (user_id, deck_id);

alter table public.shares enable row level security;
revoke all on public.shares from public, anon, authenticated;
-- Снимок не меняется: его можно создать, увидеть у себя и отключить. Чужие коды не видны, их проверяет сервер
grant select, insert, delete on public.shares to authenticated;
grant select, insert, update, delete on public.shares to service_role;

create policy "Свои коды: читать" on public.shares for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Свои коды: создавать" on public.shares for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Свои коды: отключать" on public.shares for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Колоду удалили: её код больше не работает
create function private.on_deck_gone() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.shares where user_id = new.user_id and deck_id = new.id;
  return null;
end;
$$;
revoke execute on function private.on_deck_gone() from public, anon, authenticated;
create trigger on_deck_gone after insert or update on public.records
  for each row when (new.kind = 'decks' and new.deleted = 1) execute function private.on_deck_gone();

-- ---------- Код приглашения и счёт попыток: только для серверных функций ----------

create table public.invite (
  one boolean primary key default true check (one),
  code text not null check (code ~ '^[2-9A-HJ-NP-Z]{12}$'),
  changed_at timestamptz not null default now()
);
alter table public.invite enable row level security;
revoke all on public.invite from public, anon, authenticated;
grant select, insert, update, delete on public.invite to service_role;

-- Первый код случайный. Байты 6 и 8 у uuid не совсем случайны, их не берём
insert into public.invite (code)
select string_agg(substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', 1 + (get_byte(b, i) & 31), 1), '')
from (select uuid_send(gen_random_uuid()) as b) as r, unnest(array[0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14]) as i;

create table public.attempts (
  id bigint generated always as identity primary key,
  key text not null,
  at timestamptz not null default now()
);
create index attempts_by_key on public.attempts (key, at);
alter table public.attempts enable row level security;
revoke all on public.attempts from public, anon, authenticated;
grant select, insert, update, delete on public.attempts to service_role;

-- true: ещё можно пробовать, попытка записана. p_limit: на один адрес за час, p_total: на всех за час
create function public.attempt_allowed(p_key text, p_limit integer, p_total integer) returns boolean
language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(401704);
  delete from public.attempts where at < now() - interval '1 day';
  if (select count(*) from public.attempts where key = p_key and at > now() - interval '1 hour') >= p_limit
    or (select count(*) from public.attempts
        where split_part(key, ':', 1) = split_part(p_key, ':', 1) and at > now() - interval '1 hour') >= p_total
  then return false; end if;
  insert into public.attempts (key) values (p_key);
  return true;
end;
$$;
revoke execute on function public.attempt_allowed(text, integer, integer) from public, anon, authenticated;
grant execute on function public.attempt_allowed(text, integer, integer) to service_role;

-- ---------- Картинки: закрытое хранилище, у каждого своя папка ----------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pictures', 'pictures', false, 2097152, array['image/webp', 'image/jpeg', 'image/png']);

create policy "Свои картинки: смотреть" on storage.objects for select to authenticated
  using (bucket_id = 'pictures' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Свои картинки: загружать" on storage.objects for insert to authenticated
  with check (bucket_id = 'pictures' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Свои картинки: заменять" on storage.objects for update to authenticated
  using (bucket_id = 'pictures' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'pictures' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Свои картинки: удалять" on storage.objects for delete to authenticated
  using (bucket_id = 'pictures' and (storage.foldername(name))[1] = (select auth.uid())::text);
