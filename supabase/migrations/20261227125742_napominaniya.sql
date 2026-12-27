-- Этап 5: напоминания. Раз в 5 минут база смотрит, кому пора, и только тогда зовёт функцию remind.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- ---------- Телефоны, где включены напоминания ----------

create table public.phones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  -- Адрес, по которому Apple или Google доставляют уведомление. Другие адреса не принимаем: функция шлёт туда запрос
  endpoint text not null unique check (
    char_length(endpoint) <= 1000
    and endpoint ~ '^https://(([a-z0-9-]+\.)+push\.apple\.com|fcm\.googleapis\.com|([a-z0-9-]+\.)+push\.services\.mozilla\.com|([a-z0-9-]+\.)+notify\.windows\.com)/[!-~]+$'
  ),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  -- Часовой пояс телефона, например Asia/Bishkek
  tz text not null check (char_length(tz) <= 60),
  -- За какой учебный день напоминание уже разобрано: второй раз за этот день не отправим
  morning_day date,
  evening_day date,
  -- День, когда последний раз что-то отправили
  sent_day date,
  created_at timestamptz not null default now()
);
create index phones_by_user on public.phones (user_id);

alter table public.phones enable row level security;
revoke all on public.phones from public, anon, authenticated;
grant select, delete on public.phones to authenticated;
grant insert (endpoint, p256dh, auth, tz) on public.phones to authenticated;
grant update (tz) on public.phones to authenticated;
grant select, insert, update, delete on public.phones to service_role;

create policy "Свои телефоны: читать" on public.phones for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Свои телефоны: добавлять" on public.phones for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Свои телефоны: менять" on public.phones for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Свои телефоны: убирать" on public.phones for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Неизвестный пояс не принимаем: иначе на нём споткнулась бы рассылка для всех
create function private.on_phone() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform now() at time zone new.tz;
  return new;
end;
$$;
revoke execute on function private.on_phone() from public, anon, authenticated;
create trigger on_phone before insert or update of tz on public.phones
  for each row execute function private.on_phone();

-- ---------- Кому пора ----------

-- Время и дни недели человек выбирает в приложении, они приходят обычной настройкой reminders.
-- Опоздание до часа допустимо: сервер мог быть занят. Учебный день начинается в 3:00
create function private.due_reminders(p_now timestamptz default now())
returns table (phone uuid, kind text, day date)
language sql stable set search_path = '' as $$
  with chosen as (
    select p.id, p.morning_day, p.evening_day, p_now at time zone p.tz as here,
      greatest(p.created_at, to_timestamp(coalesce(r.updated_at, 0) / 1000.0)) as since,
      r.data -> 'value' as v
    from public.phones p
    left join public.records r on r.user_id = p.user_id and r.kind = 'settings' and r.id = 'reminders' and r.deleted = 0
  ), times as (
    select c.*, k.part, k.done,
      case when c.v ->> k.part ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then c.v ->> k.part else k.usual end as clock,
      case when jsonb_typeof(c.v -> 'days') = 'array' then c.v -> 'days' else '[1,2,3,4,5,6,7]'::jsonb end as days
    from chosen c
    cross join lateral (values ('morning', '07:00', c.morning_day), ('evening', '20:00', c.evening_day)) as k (part, usual, done)
  ), waited as (
    select t.*, make_interval(mins => mod(
      extract(hour from here)::int * 60 + extract(minute from here)::int
        - split_part(clock, ':', 1)::int * 60 - split_part(clock, ':', 2)::int + 1440, 1440)) as late
    from times t
  ), planned as (
    select w.*, (w.here - w.late - interval '3 hours')::date as study_day from waited w
  )
  select id, part, study_day from planned
  where late < interval '1 hour'
    and done is distinct from study_day
    -- Только что включили или поменяли время: прошедшее не догоняем
    and date_trunc('minute', p_now) - late >= date_trunc('minute', since)
    and days @> to_jsonb(extract(isodow from study_day)::int)
$$;
revoke execute on function private.due_reminders(timestamptz) from public, anon, authenticated;

-- Ключ знают только база и функция: он случайный и лежит в Vault
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'remind_key', 'Пропуск из расписания в функцию remind');

-- Отдаёт, кому пора, и сразу отмечает: два запуска подряд одно и то же не отправят. null: ключ не тот
create function public.claim_reminders(p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  found_ jsonb;
begin
  if p_key is null or p_key is distinct from (select decrypted_secret from vault.decrypted_secrets where name = 'remind_key') then
    return null;
  end if;
  with due as (
    select phone, max(day) filter (where kind = 'morning') as morning, max(day) filter (where kind = 'evening') as evening
    from private.due_reminders() group by phone
  ), claimed as (
    update public.phones p set morning_day = coalesce(d.morning, p.morning_day), evening_day = coalesce(d.evening, p.evening_day)
    from due d
    where p.id = d.phone and (p.morning_day is distinct from coalesce(d.morning, p.morning_day) or p.evening_day is distinct from coalesce(d.evening, p.evening_day))
    returning p.id, p.user_id, p.endpoint, p.p256dh, p.auth, p.sent_day, p.created_at, d.morning, d.evening
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'person', user_id, 'endpoint', endpoint, 'p256dh', p256dh, 'auth', auth, 'sent', sent_day, 'since', created_at::date,
    -- Утро и вечер выпали на одно время: хватит одного
    'kind', case when morning is not null then 'morning' else 'evening' end, 'day', coalesce(morning, evening))), '[]'::jsonb)
  into found_ from claimed;
  return found_;
end;
$$;
revoke execute on function public.claim_reminders(text) from public, anon, authenticated;
grant execute on function public.claim_reminders(text) to service_role;

-- Всё, что нужно для текста напоминания. Самих слов и переводов здесь нет
create function public.reminder_facts(p_user uuid, p_day text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with mine as (select kind, id, data from public.records where user_id = p_user and deleted = 0)
  select jsonb_build_object(
    'settings', (select coalesce(jsonb_object_agg(id, data -> 'value'), '{}') from mine
      where kind = 'settings' and id in ('newPerDay', 'extra', 'current', 'folderOrder', 'reminders')),
    'folders', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', data -> 'name')), '[]') from mine where kind = 'folders'),
    'decks', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', data -> 'name', 'folderId', data -> 'folderId')), '[]') from mine where kind = 'decks'),
    'words', (select coalesce(jsonb_agg(jsonb_build_object('deckId', w.data -> 'deckId', 'part', p.data -> 'part', 'step', p.data -> 'step', 'due', p.data -> 'due',
        'startedAt', p.data -> 'startedAt', 'errors', p.data -> 'errors', 'streak', p.data -> 'streak', 'known', p.data -> 'known')), '[]')
      from mine w join mine p on p.kind = 'progress' and p.id = w.id
      where w.kind = 'words' and (w.data ->> 'paused') is distinct from '1'),
    'answers', (select coalesce(jsonb_agg(jsonb_build_object('wordId', data -> 'wordId', 'kind', data -> 'kind', 'ok', data -> 'ok')), '[]') from mine
      where kind = 'answers' and data ->> 'day' = p_day),
    'last', (select max(data ->> 'day') from mine where kind = 'answers' and data ->> 'day' <= p_day),
    'state', (select data ->> 'state' from mine where kind = 'days' and id = p_day)
  )
$$;
revoke execute on function public.reminder_facts(uuid, text) from public, anon, authenticated;
grant execute on function public.reminder_facts(uuid, text) to service_role;

-- ---------- Расписание ----------

create function private.remind_tick() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from private.due_reminders()) then
    perform net.http_post(
      url := 'https://cdmxmcyorhqkhmeysqxm.supabase.co/functions/v1/remind',
      headers := jsonb_build_object('content-type', 'application/json',
        'x-remind-key', (select decrypted_secret from vault.decrypted_secrets where name = 'remind_key')),
      body := '{}'::jsonb,
      timeout_milliseconds := 30000);
  end if;
end;
$$;
revoke execute on function private.remind_tick() from public, anon, authenticated;

select cron.schedule('miftah-napominaniya', '*/5 * * * *', 'select private.remind_tick()');
-- Журнал запусков хранит только последнюю неделю
select cron.schedule('miftah-uborka', '17 0 * * *', $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);
