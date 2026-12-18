-- Роль «администратор». Выполнить один раз в Supabase → SQL Editor.
-- Администратор: регистрирует и удаляет учителей и учеников.
-- Учитель: регистрирует и удаляет только учеников.

create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

-- Прямой доступ к таблице закрыт; роль проверяется функцией ниже
-- и серверной функцией add-student.
alter table public.admins enable row level security;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- Главный администратор (delanguage29@mail.ru).
-- ПРОВЕРЬТЕ: этот UUID должен совпадать с select id, email from auth.users
--            where email = 'delanguage29@mail.ru';
insert into public.admins (user_id)
select u.id from auth.users u
where u.email = 'delanguage29@mail.ru'
on conflict do nothing;

-- Администратор должен также быть учителем (для чата, звонков и политик доступа)
insert into public.teachers (user_id)
select a.user_id from public.admins a
where not exists (select 1 from public.teachers t where t.user_id = a.user_id);

select a.user_id, u.email from public.admins a join auth.users u on u.id = a.user_id;
