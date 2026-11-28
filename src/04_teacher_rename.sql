-- Учитель может менять имена учеников.
-- Выполнить в Supabase → SQL Editor. Существующие данные не меняются.
begin;

drop policy if exists "Teacher can update student profiles" on public.student_profiles;

create policy "Teacher can update student profiles" on public.student_profiles
  for update to authenticated
  using (public.is_teacher())
  with check (public.is_teacher());

commit;
