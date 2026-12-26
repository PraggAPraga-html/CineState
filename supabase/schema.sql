-- CineState database schema — execute once in Supabase > SQL Editor.
-- All personal and group data is protected with Row Level Security (RLS).

create extension if not exists pgcrypto;

-- User profiles are created automatically when a Google account signs in.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  display_name text not null default 'Cinéfilo',
  avatar_url text,
  bio text,
  onboarded boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists profiles_username_lower_unique on public.profiles (lower(username));

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;
drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at before update on public.profiles
for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  base_name text;
begin
  base_name := coalesce(
    nullif(new.raw_user_meta_data->>'preferred_username', ''),
    nullif(new.raw_user_meta_data->>'name', ''),
    nullif(split_part(coalesce(new.email, 'cinéfilo'), '@', 1), ''),
    'cinefilo'
  );
  base_name := regexp_replace(lower(base_name), '[^a-z0-9_]', '', 'g');
  if length(base_name) < 3 then base_name := 'cinefilo'; end if;
  insert into public.profiles (id, username, display_name, avatar_url)
  values (
    new.id,
    left(base_name, 18) || '_' || substr(replace(new.id::text, '-', ''), 1, 5),
    coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), nullif(new.raw_user_meta_data->>'name', ''), base_name),
    nullif(new.raw_user_meta_data->>'avatar_url', '')
  ) on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created_cinestate on auth.users;
create trigger on_auth_user_created_cinestate after insert on auth.users
for each row execute procedure public.handle_new_user();

create table if not exists public.watched_movies (
  user_id uuid not null references auth.users(id) on delete cascade,
  tmdb_id bigint not null,
  watched_at date not null default current_date,
  personal_rating numeric(2,1) check (personal_rating is null or (personal_rating >= 0 and personal_rating <= 5 and personal_rating * 2 = trunc(personal_rating * 2))),
  review text,
  is_favorite boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, tmdb_id)
);

create table if not exists public.watchlist_movies (
  user_id uuid not null references auth.users(id) on delete cascade,
  tmdb_id bigint not null,
  added_at timestamptz not null default now(),
  primary key (user_id, tmdb_id)
);

create table if not exists public.cine_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 50),
  description text,
  image_url text,
  invite_code text not null unique,
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.group_members (
  group_id uuid not null references public.cine_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table if not exists public.group_movies (
  group_id uuid not null references public.cine_groups(id) on delete cascade,
  tmdb_id bigint not null,
  added_by uuid not null references auth.users(id) on delete cascade,
  status text not null default 'watchlist' check (status in ('watchlist', 'watched')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (group_id, tmdb_id)
);

create table if not exists public.group_ratings (
  group_id uuid not null,
  tmdb_id bigint not null,
  user_id uuid not null,
  rating numeric(2,1) not null check (rating >= 0 and rating <= 5 and rating * 2 = trunc(rating * 2)),
  review text,
  rated_at timestamptz not null default now(),
  primary key (group_id, tmdb_id, user_id),
  foreign key (group_id, tmdb_id) references public.group_movies(group_id, tmdb_id) on delete cascade,
  foreign key (group_id, user_id) references public.group_members(group_id, user_id) on delete cascade
);

-- Create a group and its owner membership atomically.
create or replace function public.create_cine_group(p_name text, p_description text default null, p_image_url text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare new_group_id uuid; new_code text;
begin
  if auth.uid() is null then raise exception 'É necessário entrar na conta.'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 or length(trim(p_name)) > 50 then
    raise exception 'O nome do grupo precisa ter entre 2 e 50 caracteres.';
  end if;
  new_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into public.cine_groups (name, description, image_url, invite_code, owner_id)
  values (trim(p_name), nullif(trim(p_description), ''), nullif(trim(p_image_url), ''), new_code, auth.uid())
  returning id into new_group_id;
  insert into public.group_members (group_id, user_id, role) values (new_group_id, auth.uid(), 'owner');
  return new_group_id;
end;
$$;

-- Joining by invite code is handled on the server, so non-members do not need read access to private groups.
create or replace function public.join_group_by_invite(p_invite_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare target_group_id uuid;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta para participar.'; end if;
  select id into target_group_id from public.cine_groups where upper(invite_code) = upper(trim(p_invite_code));
  if target_group_id is null then raise exception 'Código de convite não encontrado.'; end if;
  insert into public.group_members (group_id, user_id, role)
  values (target_group_id, auth.uid(), 'member') on conflict (group_id, user_id) do nothing;
  return target_group_id;
end;
$$;

revoke all on function public.create_cine_group(text, text, text) from public, anon;
revoke all on function public.join_group_by_invite(text) from public, anon;
grant execute on function public.create_cine_group(text, text, text) to authenticated;
grant execute on function public.join_group_by_invite(text) to authenticated;

-- SECURITY DEFINER helpers avoid recursive RLS checks when policies inspect membership.
create or replace function public.is_group_member(p_group_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members where group_id = p_group_id and user_id = auth.uid());
$$;
create or replace function public.is_group_admin(p_group_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members where group_id = p_group_id and user_id = auth.uid() and role in ('owner','admin'));
$$;
revoke all on function public.is_group_member(uuid) from public, anon;
revoke all on function public.is_group_admin(uuid) from public, anon;
grant execute on function public.is_group_member(uuid) to authenticated;
grant execute on function public.is_group_admin(uuid) to authenticated;

-- Row Level Security
alter table public.profiles enable row level security;
alter table public.watched_movies enable row level security;
alter table public.watchlist_movies enable row level security;
alter table public.cine_groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_movies enable row level security;
alter table public.group_ratings enable row level security;

drop policy if exists "Profiles readable by signed-in users" on public.profiles;
create policy "Profiles readable by signed-in users" on public.profiles
for select to authenticated using (true);
drop policy if exists "Users insert own profile" on public.profiles;
create policy "Users insert own profile" on public.profiles
for insert to authenticated with check (id = auth.uid());
drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile" on public.profiles
for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Personal lists: only the owner may read or change them.
drop policy if exists "Read own watched movies" on public.watched_movies;
create policy "Read own watched movies" on public.watched_movies for select to authenticated using (user_id = auth.uid());
drop policy if exists "Insert own watched movies" on public.watched_movies;
create policy "Insert own watched movies" on public.watched_movies for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "Update own watched movies" on public.watched_movies;
create policy "Update own watched movies" on public.watched_movies for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "Delete own watched movies" on public.watched_movies;
create policy "Delete own watched movies" on public.watched_movies for delete to authenticated using (user_id = auth.uid());

drop policy if exists "Read own watchlist" on public.watchlist_movies;
create policy "Read own watchlist" on public.watchlist_movies for select to authenticated using (user_id = auth.uid());
drop policy if exists "Insert own watchlist" on public.watchlist_movies;
create policy "Insert own watchlist" on public.watchlist_movies for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "Delete own watchlist" on public.watchlist_movies;
create policy "Delete own watchlist" on public.watchlist_movies for delete to authenticated using (user_id = auth.uid());

-- Groups are visible only to their members.
drop policy if exists "Members read their groups" on public.cine_groups;
create policy "Members read their groups" on public.cine_groups for select to authenticated
using (public.is_group_member(id));
drop policy if exists "Owners update their groups" on public.cine_groups;
create policy "Owners update their groups" on public.cine_groups for update to authenticated
using (public.is_group_admin(id))
with check (public.is_group_admin(id));
drop policy if exists "Owners delete their groups" on public.cine_groups;
create policy "Owners delete their groups" on public.cine_groups for delete to authenticated
using (owner_id = auth.uid());

drop policy if exists "Members read memberships" on public.group_members;
create policy "Members read memberships" on public.group_members for select to authenticated
using (user_id = auth.uid() or public.is_group_member(group_id));
-- Membership creation goes through the SECURITY DEFINER invite RPC or group creation RPC.
drop policy if exists "Members leave groups" on public.group_members;
create policy "Members leave groups" on public.group_members for delete to authenticated
using (user_id = auth.uid() and role <> 'owner');

drop policy if exists "Members read group movies" on public.group_movies;
create policy "Members read group movies" on public.group_movies for select to authenticated
using (public.is_group_member(group_id));
drop policy if exists "Members add group movies" on public.group_movies;
create policy "Members add group movies" on public.group_movies for insert to authenticated
with check (added_by = auth.uid() and public.is_group_member(group_id));
drop policy if exists "Members update group movies" on public.group_movies;
create policy "Members update group movies" on public.group_movies for update to authenticated
using (public.is_group_member(group_id))
with check (public.is_group_member(group_id));
drop policy if exists "Suggesters or admins remove group movies" on public.group_movies;
create policy "Suggesters or admins remove group movies" on public.group_movies for delete to authenticated
using (added_by = auth.uid() or public.is_group_admin(group_id));

drop policy if exists "Members read group ratings" on public.group_ratings;
create policy "Members read group ratings" on public.group_ratings for select to authenticated
using (public.is_group_member(group_id));
drop policy if exists "Users create own group rating" on public.group_ratings;
create policy "Users create own group rating" on public.group_ratings for insert to authenticated
with check (user_id = auth.uid() and public.is_group_member(group_id));
drop policy if exists "Users update own group rating" on public.group_ratings;
create policy "Users update own group rating" on public.group_ratings for update to authenticated
using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_group_member(group_id));
drop policy if exists "Users delete own group rating" on public.group_ratings;
create policy "Users delete own group rating" on public.group_ratings for delete to authenticated using (user_id = auth.uid());

-- Public avatar images. Each user can upload/update/delete only inside their own folder: avatars/<user-id>/...
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do nothing;
drop policy if exists "Avatar images are public" on storage.objects;
create policy "Avatar images are public" on storage.objects for select using (bucket_id = 'avatars');
drop policy if exists "Users upload their own avatars" on storage.objects;
create policy "Users upload their own avatars" on storage.objects for insert to authenticated
with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users update their own avatars" on storage.objects;
create policy "Users update their own avatars" on storage.objects for update to authenticated
using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users delete their own avatars" on storage.objects;
create policy "Users delete their own avatars" on storage.objects for delete to authenticated
using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
