-- ============================================================
-- moon — схема Supabase для реального форума
-- Выполните весь файл в Supabase → SQL Editor → Run.
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- Профили ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null,
  bio text not null default '',
  distro text not null default 'Linux',
  hue integer not null default 100 check (hue between 0 and 359),
  role text not null default 'member' check (role in ('member', 'moderator', 'admin')),
  location text not null default '',
  links jsonb not null default '{}'::jsonb,
  joined date not null default current_date,
  created_at timestamptz not null default now()
);

create unique index if not exists profiles_username_lower_idx
  on public.profiles (lower(username));

-- ---------- Темы ----------
create table if not exists public.threads (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles (id) on delete cascade,
  category text not null check (category in ('general', 'distros', 'help', 'rice', 'news', 'dev')),
  title text not null check (char_length(title) between 8 and 160),
  body text not null check (char_length(body) between 30 and 12000),
  tags text[] not null default '{}'::text[],
  pinned boolean not null default false,
  locked boolean not null default false,
  solved boolean not null default false,
  solved_reply_id uuid,
  views integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists threads_created_idx on public.threads (created_at desc);
create index if not exists threads_category_idx on public.threads (category);

-- ---------- Ответы ----------
create table if not exists public.replies (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.threads (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 2 and 6000),
  created_at timestamptz not null default now()
);

create index if not exists replies_thread_idx on public.replies (thread_id, created_at);
alter table public.threads
  drop constraint if exists threads_solved_reply_fk;
alter table public.threads
  add constraint threads_solved_reply_fk
  foreign key (solved_reply_id) references public.replies (id) on delete set null;

-- ---------- Лайки и закладки ----------
create table if not exists public.thread_likes (
  thread_id uuid not null references public.threads (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (thread_id, user_id)
);

create table if not exists public.reply_likes (
  reply_id uuid not null references public.replies (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (reply_id, user_id)
);

create table if not exists public.thread_bookmarks (
  thread_id uuid not null references public.threads (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (thread_id, user_id)
);

create table if not exists public.news_bookmarks (
  news_id text not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (news_id, user_id)
);

-- ---------- Служебные функции ----------
create or replace function public.is_moderator()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role in ('admin', 'moderator')
  );
$$;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists threads_touch_updated_at on public.threads;
create trigger threads_touch_updated_at
  before update on public.threads
  for each row execute procedure public.touch_updated_at();

-- Первый зарегистрированный пользователь становится администратором.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  uname text;
  first_user boolean;
begin
  perform pg_advisory_xact_lock(918273);

  uname := coalesce(nullif(trim(new.raw_user_meta_data ->> 'username'), ''), split_part(new.email, '@', 1));
  uname := regexp_replace(uname, '[^a-zA-Zа-яА-ЯёЁ0-9_. -]', '', 'g');
  uname := left(trim(uname), 24);
  if char_length(uname) < 3 then
    uname := 'moon_' || substr(new.id::text, 1, 6);
  end if;

  if exists (select 1 from public.profiles where lower(username) = lower(uname)) then
    uname := left(uname, 18) || '_' || substr(new.id::text, 1, 4);
  end if;

  first_user := not exists (select 1 from public.profiles);

  insert into public.profiles (id, username, distro, hue, role)
  values (
    new.id,
    uname,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'distro'), ''), 'Linux'),
    floor(random() * 360)::int,
    case when first_user then 'admin' else 'member' end
  );

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Защита полей профиля от самостоятельной выдачи роли.
create or replace function public.protect_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_moderator() then
    new.role := old.role;
    new.joined := old.joined;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_protect_fields on public.profiles;
create trigger profiles_protect_fields
  before update on public.profiles
  for each row execute procedure public.protect_profile_fields();

-- Закреплять и закрывать темы может только модератор.
create or replace function public.protect_thread_flags()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_moderator() then
    new.pinned := old.pinned;
    new.locked := old.locked;
    new.author_id := old.author_id;
  end if;
  return new;
end;
$$;

drop trigger if exists threads_protect_flags on public.threads;
create trigger threads_protect_flags
  before update on public.threads
  for each row execute procedure public.protect_thread_flags();

-- В закрытую тему нельзя добавить ответ.
create or replace function public.check_thread_locked()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.threads where id = new.thread_id and locked = true) then
    raise exception 'Тема закрыта';
  end if;
  return new;
end;
$$;

drop trigger if exists replies_check_locked on public.replies;
create trigger replies_check_locked
  before insert on public.replies
  for each row execute procedure public.check_thread_locked();

-- Атомарный счётчик просмотров.
create or replace function public.increment_thread_views(p_thread uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.threads set views = views + 1 where id = p_thread;
$$;

revoke all on function public.increment_thread_views(uuid) from public;
grant execute on function public.increment_thread_views(uuid) to anon, authenticated;

-- ---------- RLS ----------
alter table public.profiles enable row level security;
alter table public.threads enable row level security;
alter table public.replies enable row level security;
alter table public.thread_likes enable row level security;
alter table public.reply_likes enable row level security;
alter table public.thread_bookmarks enable row level security;
alter table public.news_bookmarks enable row level security;

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to anon, authenticated using (true);

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update to authenticated
  using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists threads_read on public.threads;
create policy threads_read on public.threads for select to anon, authenticated using (true);

drop policy if exists threads_insert on public.threads;
create policy threads_insert on public.threads for insert to authenticated
  with check (auth.uid() = author_id);

drop policy if exists threads_update on public.threads;
create policy threads_update on public.threads for update to authenticated
  using (auth.uid() = author_id or public.is_moderator())
  with check (auth.uid() = author_id or public.is_moderator());

drop policy if exists threads_delete on public.threads;
create policy threads_delete on public.threads for delete to authenticated
  using (auth.uid() = author_id or public.is_moderator());

drop policy if exists replies_read on public.replies;
create policy replies_read on public.replies for select to anon, authenticated using (true);

drop policy if exists replies_insert on public.replies;
create policy replies_insert on public.replies for insert to authenticated
  with check (auth.uid() = author_id);

drop policy if exists replies_update on public.replies;
create policy replies_update on public.replies for update to authenticated
  using (auth.uid() = author_id or public.is_moderator())
  with check (auth.uid() = author_id or public.is_moderator());

drop policy if exists replies_delete on public.replies;
create policy replies_delete on public.replies for delete to authenticated
  using (auth.uid() = author_id or public.is_moderator());

drop policy if exists thread_likes_read on public.thread_likes;
create policy thread_likes_read on public.thread_likes for select to anon, authenticated using (true);

drop policy if exists thread_likes_insert on public.thread_likes;
create policy thread_likes_insert on public.thread_likes for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists thread_likes_delete on public.thread_likes;
create policy thread_likes_delete on public.thread_likes for delete to authenticated
  using (auth.uid() = user_id);

drop policy if exists reply_likes_read on public.reply_likes;
create policy reply_likes_read on public.reply_likes for select to anon, authenticated using (true);

drop policy if exists reply_likes_insert on public.reply_likes;
create policy reply_likes_insert on public.reply_likes for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists reply_likes_delete on public.reply_likes;
create policy reply_likes_delete on public.reply_likes for delete to authenticated
  using (auth.uid() = user_id);

drop policy if exists thread_bookmarks_own on public.thread_bookmarks;
create policy thread_bookmarks_own on public.thread_bookmarks for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists news_bookmarks_own on public.news_bookmarks;
create policy news_bookmarks_own on public.news_bookmarks for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------- Гранты ----------
grant usage on schema public to anon, authenticated;
grant select on public.profiles, public.threads, public.replies, public.thread_likes, public.reply_likes to anon, authenticated;
grant insert, update, delete on public.threads, public.replies, public.thread_likes, public.reply_likes to authenticated;
grant insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.thread_bookmarks, public.news_bookmarks to authenticated;
grant execute on function public.is_moderator() to anon, authenticated;

-- ---------- Realtime (необязательно, но полезно) ----------
do $$
begin
  begin
    alter publication supabase_realtime add table public.threads;
  exception when duplicate_object then null; when undefined_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.replies;
  exception when duplicate_object then null; when undefined_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.thread_likes;
  exception when duplicate_object then null; when undefined_object then null;
  end;
end $$;

-- Готово. Теперь создайте пользователя через сайт:
-- первый зарегистрированный получит роль admin.
