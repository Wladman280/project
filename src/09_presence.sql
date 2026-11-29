-- Статусы «онлайн / офлайн / занят» и время последнего посещения.
-- Выполнить в Supabase → SQL Editor. Существующие данные не меняются.
-- Нужны уже имеющиеся функции public.is_teacher() и public.teacher_id().
begin;

-- Отдельная строка на каждую открытую вкладку или устройство: тогда
-- свободный компьютер не снимает «занят», пока идёт разговор с телефона
create table if not exists public.user_presence (
  user_id uuid not null references auth.users (id) on delete cascade,
  device_id uuid not null,
  state text not null check (state in ('online', 'busy', 'offline')),
  seq bigint not null,
  seen_at timestamptz not null default now(),
  primary key (user_id, device_id)
);

-- Напрямую таблицу никто не читает и не меняет, только через функции ниже
alter table public.user_presence enable row level security;
revoke all on public.user_presence from anon, authenticated;

-- Сайт сообщает о себе. Время ставит база, часы телефона не важны
create or replace function public.presence_ping(
  p_device uuid,
  p_state text,
  p_seq bigint
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Нужно войти';
  end if;

  insert into public.user_presence as p (user_id, device_id, state, seq, seen_at)
  values (auth.uid(), p_device, p_state, p_seq, now())
  on conflict (user_id, device_id) do update
    set state = excluded.state, seq = excluded.seq, seen_at = excluded.seen_at
    -- Запоздавший старый запрос не отменяет более новый
    where excluded.seq > p.seq;

  delete from public.user_presence p
  where p.user_id = auth.uid()
    and p.device_id <> p_device
    and p.seen_at < now() - interval '1 day';
end;
$$;

-- Учитель видит учеников: онлайн или нет и когда были в сети.
-- Ученик видит только учителя: онлайн, офлайн или занят, без времени.
-- Без сигналов дольше 70 секунд — офлайн (пропала сеть, телефон уснул)
create or replace function public.presence_list()
returns table (user_id uuid, status text, last_seen timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with people as (
    select
      p.user_id as id,
      bool_or(p.state = 'busy' and p.seen_at > now() - interval '70 seconds') as busy,
      bool_or(p.state <> 'offline' and p.seen_at > now() - interval '70 seconds') as online,
      max(p.seen_at) as seen
    from public.user_presence p
    group by p.user_id
  )
  select
    people.id,
    case when people.online then 'online' else 'offline' end,
    people.seen
  from people
  where public.is_teacher() and people.id <> auth.uid()
  union all
  select
    people.id,
    case
      when people.busy then 'busy'
      when people.online then 'online'
      else 'offline'
    end,
    null::timestamptz
  from people
  where auth.uid() is not null
    and public.is_teacher() is not true
    and people.id = public.teacher_id();
$$;

revoke all on function public.presence_ping(uuid, text, bigint) from public, anon;
revoke all on function public.presence_list() from public, anon;
grant execute on function public.presence_ping(uuid, text, bigint) to authenticated;
grant execute on function public.presence_list() to authenticated;

commit;

-- Проверка: должно быть 2
select count(*) as functions
from pg_proc
where pronamespace = 'public'::regnamespace
  and proname in ('presence_ping', 'presence_list');
