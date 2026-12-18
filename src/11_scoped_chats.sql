-- Ученик виден и пишет только своему учителю. Администратор не видит чаты
-- учеников (пока в системе нет ни одного учителя, кроме него). Учитель и
-- администратор видят друг друга: диалог «учитель — админ» хранится как
-- личный чат учителя (student_id = id учителя).
-- Выполнить один раз в Supabase → SQL Editor. Сообщения не удаляются.
-- Нужна уже выполненная миграция 10_admin_roles.sql.
begin;

-- У ученика есть владелец — учитель, который его создал.
-- Пусто — ученик общий: его видят все учителя, кроме администратора.
alter table public.student_profiles
  add column if not exists teacher_id uuid references auth.users (id) on delete set null;

-- Профиль есть у каждого учителя и администратора, чтобы они были в списках
insert into public.student_profiles (id, full_name)
select u.id,
       coalesce(
         nullif(u.raw_user_meta_data ->> 'full_name', ''),
         case when exists (select 1 from public.admins a where a.user_id = u.id)
              then 'Администратор' else 'Учитель' end)
from auth.users u
where u.id in (select user_id from public.teachers)
   or u.id in (select user_id from public.admins)
on conflict (id) do nothing;

create or replace function public.can_access_dialog(d uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    d = (select auth.uid())
    or (
      (select public.is_teacher())
      and case
        when (select public.is_admin()) then
          -- админ: диалоги с учителями; с учениками — только пока других учителей нет
          exists (select 1 from public.teachers t where t.user_id = d)
          or not exists (
            select 1 from public.teachers t
            where not exists (select 1 from public.admins a where a.user_id = t.user_id))
        else
          not exists (select 1 from public.teachers t where t.user_id = d)
          and exists (
            select 1 from public.student_profiles p
            where p.id = d
              and (p.teacher_id is null or p.teacher_id = (select auth.uid())))
      end
    )
$$;

-- Чьи профили видит учитель: своих и общих учеников, администратора, себя
create or replace function public.can_see_profile(p uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select public.is_teacher()) and (
    (select public.is_admin())
    or p = (select auth.uid())
    or exists (select 1 from public.admins a where a.user_id = p)
    or (
      not exists (select 1 from public.teachers t where t.user_id = p)
      and exists (
        select 1 from public.student_profiles s
        where s.id = p
          and (s.teacher_id is null or s.teacher_id = (select auth.uid())))
    )
  )
$$;

-- Чьё имя может менять учитель
create or replace function public.can_manage_profile(p uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select public.is_teacher()) and (
    (select public.is_admin())
    or (
      not exists (select 1 from public.admins a where a.user_id = p)
      and not exists (select 1 from public.teachers t where t.user_id = p)
      and exists (
        select 1 from public.student_profiles s
        where s.id = p
          and (s.teacher_id is null or s.teacher_id = (select auth.uid())))
    )
  )
$$;

revoke all on function public.can_access_dialog(uuid), public.can_see_profile(uuid),
  public.can_manage_profile(uuid) from public, anon;
grant execute on function public.can_access_dialog(uuid), public.can_see_profile(uuid),
  public.can_manage_profile(uuid) to authenticated;

-- Кто «мой учитель»: у ученика — его учитель, у учителя — администратор
create or replace function public.teacher_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.teacher_id from public.student_profiles p
      where p.id = (select auth.uid()) and p.teacher_id is not null),
    (select a.user_id from public.admins a
      where (select public.is_teacher()) and not (select public.is_admin())
      limit 1),
    (select t.user_id from public.teachers t
      where not exists (select 1 from public.admins a where a.user_id = t.user_id)
      order by t.user_id limit 1),
    (select user_id from public.teachers limit 1)
  )
$$;

-- Список собеседников для панели учителя / администратора
create or replace function public.chat_peers()
returns table (dialog_id uuid, peer_id uuid, full_name text, kind text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.id, p.full_name, 'teacher'::text
  from public.student_profiles p
  where (select public.is_admin()) and p.id <> (select auth.uid())
    and exists (select 1 from public.teachers t where t.user_id = p.id)
  union all
  select p.id, p.id, p.full_name, 'student'::text
  from public.student_profiles p
  where (select public.is_teacher()) and p.id <> (select auth.uid())
    and not exists (select 1 from public.teachers t where t.user_id = p.id)
    and public.can_access_dialog(p.id)
  union all
  select (select auth.uid()), a.user_id, coalesce(p.full_name, 'Администратор'), 'admin'::text
  from public.admins a
  left join public.student_profiles p on p.id = a.user_id
  where (select public.is_teacher()) and not (select public.is_admin())
$$;
revoke all on function public.chat_peers() from public, anon;
grant execute on function public.chat_peers() to authenticated;

-- Сообщения
drop policy if exists "messages: читать свой диалог" on public.messages;
create policy "messages: читать свой диалог" on public.messages
  for select to authenticated
  using (public.can_access_dialog(student_id));

drop policy if exists "messages: писать в свой диалог" on public.messages;
create policy "messages: писать в свой диалог" on public.messages
  for insert to authenticated
  with check (sender_id = (select auth.uid()) and public.can_access_dialog(student_id));

drop policy if exists "messages: отмечать прочитанным" on public.messages;
create policy "messages: отмечать прочитанным" on public.messages
  for update to authenticated
  using (sender_id <> (select auth.uid()) and public.can_access_dialog(student_id))
  with check (sender_id <> (select auth.uid()) and public.can_access_dialog(student_id));

drop policy if exists "messages: удаляет учитель" on public.messages;
create policy "messages: удаляет учитель" on public.messages
  for delete to authenticated
  using (public.is_teacher() and public.can_access_dialog(student_id));

-- Сигналы видеозвонков
drop policy if exists "calls: видят участники" on public.call_signals;
create policy "calls: видят участники" on public.call_signals
  for select to authenticated
  using (public.can_access_dialog(student_id));

drop policy if exists "calls: отправляют участники" on public.call_signals;
create policy "calls: отправляют участники" on public.call_signals
  for insert to authenticated
  with check (sender_id = auth.uid() and public.can_access_dialog(student_id));

drop policy if exists "calls: удаляют старые" on public.call_signals;
create policy "calls: удаляют старые" on public.call_signals
  for delete to authenticated
  using (public.can_access_dialog(student_id) and created_at < now() - interval '1 hour');

-- Профили
drop policy if exists "Teacher can view student profiles" on public.student_profiles;
create policy "Teacher can view student profiles" on public.student_profiles
  for select to authenticated
  using (public.can_see_profile(id));

drop policy if exists "Teacher can update student profiles" on public.student_profiles;
create policy "Teacher can update student profiles" on public.student_profiles
  for update to authenticated
  using (public.can_manage_profile(id))
  with check (public.can_manage_profile(id));

-- Кто онлайн: учитель видит только тех, кого он может видеть
create or replace function public.presence_list()
returns table (user_id uuid, status text, last_seen timestamptz)
language sql
stable
security definer
set search_path = 'public', 'pg_temp'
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
    and public.can_see_profile(people.id)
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

commit;

-- Проверка: у каждого учителя и администратора есть профиль
select u.email,
       exists (select 1 from public.student_profiles p where p.id = u.id) as has_profile
from auth.users u
where u.id in (select user_id from public.teachers);
