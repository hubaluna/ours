-- Private per-user tasks (zero partner access, no shared activity feed, no realtime)

create table if not exists public.personal_tasks (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200),
  note text not null default '' check (length(note) <= 1000),
  due_date date,
  completed boolean not null default false,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists personal_tasks_user_completed
  on public.personal_tasks(user_id, completed, created_at desc);

drop trigger if exists touch_updated on public.personal_tasks;
create trigger touch_updated
  before update on public.personal_tasks
  for each row execute function public.touch_updated_at();

alter table public.personal_tasks enable row level security;
revoke all on public.personal_tasks from anon, authenticated;

drop policy if exists personal_tasks_select on public.personal_tasks;
create policy personal_tasks_select on public.personal_tasks
  for select to authenticated
  using (user_id = auth.uid() and couple_id = public.current_couple());

drop policy if exists personal_tasks_insert on public.personal_tasks;
create policy personal_tasks_insert on public.personal_tasks
  for insert to authenticated
  with check (user_id = auth.uid() and couple_id = public.current_couple());

drop policy if exists personal_tasks_update on public.personal_tasks;
create policy personal_tasks_update on public.personal_tasks
  for update to authenticated
  using (user_id = auth.uid() and couple_id = public.current_couple())
  with check (user_id = auth.uid() and couple_id = public.current_couple());

drop policy if exists personal_tasks_delete on public.personal_tasks;
create policy personal_tasks_delete on public.personal_tasks
  for delete to authenticated
  using (user_id = auth.uid() and couple_id = public.current_couple());

grant select, insert, delete on public.personal_tasks to authenticated;
grant update (title, note, due_date, completed, completed_at) on public.personal_tasks to authenticated;
