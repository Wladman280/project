-- Видеозвонки: учитель и ученик обмениваются служебными сигналами,
-- чтобы соединить свои телефоны. Само видео в базу не попадает.
begin;

create table if not exists public.call_signals (
  id bigint generated always as identity primary key,
  student_id uuid not null references public.student_profiles (id) on delete cascade,
  sender_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  call_id uuid not null,
  kind text not null check (kind in ('invite', 'accept', 'offer', 'answer', 'ice', 'hangup')),
  data jsonb not null default '{}'::jsonb check (octet_length(data::text) <= 60000),
  created_at timestamptz not null default now()
);

create index if not exists call_signals_call on public.call_signals (call_id, id);
create index if not exists call_signals_student on public.call_signals (student_id, created_at);

alter table public.call_signals enable row level security;

revoke all on public.call_signals from anon, authenticated;
grant select, delete on public.call_signals to authenticated;
grant insert (student_id, call_id, kind, data) on public.call_signals to authenticated;

drop policy if exists "calls: видят участники" on public.call_signals;
create policy "calls: видят участники" on public.call_signals
  for select to authenticated
  using (student_id = auth.uid() or public.is_teacher());

drop policy if exists "calls: отправляют участники" on public.call_signals;
create policy "calls: отправляют участники" on public.call_signals
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and (student_id = auth.uid() or public.is_teacher())
  );

drop policy if exists "calls: удаляют старые" on public.call_signals;
create policy "calls: удаляют старые" on public.call_signals
  for delete to authenticated
  using (
    (student_id = auth.uid() or public.is_teacher())
    and created_at < now() - interval '1 hour'
  );

-- Вызов должен приходить сразу, без обновления страницы
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'call_signals'
  ) then
    alter publication supabase_realtime add table public.call_signals;
  end if;
end $$;

commit;

-- Проверка: должно быть 3 и 1
select
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'call_signals') as policies,
  (select count(*) from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'call_signals') as realtime;
