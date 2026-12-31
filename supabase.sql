-- QuizBoard v0.2. Run once in the Supabase SQL Editor.
begin;
create schema if not exists quizboard_private;
revoke all on schema quizboard_private from public, anon, authenticated;

create table if not exists quizboard_private.rooms (
 id uuid primary key default gen_random_uuid(),
 code text unique not null,
 host_token uuid not null default gen_random_uuid(),
 expires_at timestamptz not null default now() + interval '4 hours'
);
create table if not exists quizboard_private.players (
 room_id uuid not null references quizboard_private.rooms(id) on delete cascade,
 slot integer not null check (slot between 1 and 6),
 nickname text not null check (char_length(nickname) between 1 and 40),
 token uuid not null default gen_random_uuid(),
 primary key(room_id,slot)
);
-- The realtime table contains no room codes, names, or credentials.
create table if not exists public.qb_state (
 id uuid primary key references quizboard_private.rooms(id) on delete cascade,
 phase text not null default 'lobby' check (phase in ('lobby','closed','open','locked','ended')),
 epoch integer not null default 0,
 winner integer,
 blocked integer[] not null default '{}',
 deadline timestamptz,
 version bigint not null default 0,
 expires_at timestamptz not null
);
alter table public.qb_state enable row level security;
revoke all on public.qb_state from public, anon, authenticated;
grant select on public.qb_state to anon, authenticated;
drop policy if exists qb_read_active on public.qb_state;
create policy qb_read_active on public.qb_state for select to anon, authenticated using (expires_at > now());
do $$ begin
 if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='qb_state') then
   alter publication supabase_realtime add table public.qb_state;
 end if;
end $$;

create or replace function public.qb_create_room() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r quizboard_private.rooms; c text;
begin
 delete from quizboard_private.rooms where expires_at <= now();
 loop
  c := lpad(floor(random()*1000000)::integer::text,6,'0');
  insert into quizboard_private.rooms(code) values(c) on conflict(code) do nothing returning * into r;
  exit when r.id is not null;
 end loop;
 insert into public.qb_state(id,expires_at) values(r.id,r.expires_at);
 return jsonb_build_object('id',r.id,'code',r.code,'host_token',r.host_token);
end $$;

create or replace function public.qb_join_room(p_code text,p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r quizboard_private.rooms; s public.qb_state; p quizboard_private.players; n integer;
begin
 if p_name is null or char_length(btrim(p_name)) not between 1 and 40 then raise exception 'Enter a nickname (1–40 characters)'; end if;
 select * into r from quizboard_private.rooms where code=p_code and expires_at>now() for update;
 if not found then raise exception 'Room not found or expired'; end if;
 select * into s from public.qb_state where id=r.id for update;
 if s.phase<>'lobby' then raise exception 'This game has already started'; end if;
 select i into n from generate_series(1,6) i where not exists(select 1 from quizboard_private.players x where x.room_id=r.id and x.slot=i) order by i limit 1;
 if n is null then raise exception 'Room is full'; end if;
 insert into quizboard_private.players(room_id,slot,nickname) values(r.id,n,btrim(p_name)) returning * into p;
 update public.qb_state set version=version+1 where id=r.id;
 return jsonb_build_object('id',r.id,'slot',p.slot,'token',p.token,'nickname',p.nickname);
end $$;

create or replace function public.qb_roster(p_id uuid,p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
 if not exists(select 1 from quizboard_private.rooms where id=p_id and host_token=p_token and expires_at>now()) then raise exception 'Invalid or expired host session'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('slot',slot,'nickname',nickname) order by slot) from quizboard_private.players where room_id=p_id),'[]'::jsonb);
end $$;

create or replace function public.qb_host_action(p_id uuid,p_token uuid,p_action text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.qb_state;
begin
 if not exists(select 1 from quizboard_private.rooms where id=p_id and host_token=p_token and expires_at>now()) then raise exception 'Invalid or expired host session'; end if;
 select * into s from public.qb_state where id=p_id for update;
 if s.phase='ended' then return to_jsonb(s); end if;
 case p_action
 when 'start' then
   if s.phase<>'lobby' or not exists(select 1 from quizboard_private.players where room_id=p_id) then raise exception 'At least one player must join'; end if;
   update public.qb_state set phase='closed',version=version+1 where id=p_id;
 when 'open' then
   if s.phase='lobby' then raise exception 'Start the game first'; end if;
   update public.qb_state set phase='open',epoch=epoch+1,winner=null,blocked='{}',deadline=clock_timestamp()+interval '20 seconds',version=version+1 where id=p_id;
 when 'retry' then
   if s.phase<>'locked' then raise exception 'No buzz to retry'; end if;
   update public.qb_state set phase='open',epoch=epoch+1,blocked=array_append(blocked,winner),winner=null,deadline=clock_timestamp()+interval '20 seconds',version=version+1 where id=p_id;
 when 'stop' then
   if s.phase='open' then update public.qb_state set phase='closed',deadline=null,version=version+1 where id=p_id; end if;
 when 'close' then
   update public.qb_state set phase='closed',winner=null,deadline=null,version=version+1 where id=p_id;
 when 'end' then
   update public.qb_state set phase='ended',winner=null,deadline=null,version=version+1 where id=p_id;
 else raise exception 'Unknown host action';
 end case;
 select * into s from public.qb_state where id=p_id;
 return to_jsonb(s);
end $$;

create or replace function public.qb_buzz(p_id uuid,p_token uuid,p_epoch integer,p_slot integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.qb_state;
begin
 if not exists(select 1 from quizboard_private.players p join quizboard_private.rooms r on r.id=p.room_id where p.room_id=p_id and p.slot=p_slot and p.token=p_token and r.expires_at>now())
 and not exists(select 1 from quizboard_private.rooms r join quizboard_private.players p on p.room_id=r.id where r.id=p_id and r.host_token=p_token and p.slot=p_slot and r.expires_at>now()) then
   raise exception 'Invalid player session';
 end if;
 -- Both phone and keyboard requests contend on the same row.
 select * into s from public.qb_state where id=p_id for update;
 if s.phase='open' and s.epoch=p_epoch and s.deadline>clock_timestamp() and not (p_slot=any(s.blocked)) then
   update public.qb_state set phase='locked',winner=p_slot,version=version+1 where id=p_id returning * into s;
 end if;
 return to_jsonb(s);
end $$;

revoke all on function public.qb_create_room() from public, anon, authenticated;
revoke all on function public.qb_join_room(text,text) from public, anon, authenticated;
revoke all on function public.qb_roster(uuid,uuid) from public, anon, authenticated;
revoke all on function public.qb_host_action(uuid,uuid,text) from public, anon, authenticated;
revoke all on function public.qb_buzz(uuid,uuid,integer,integer) from public, anon, authenticated;
grant execute on function public.qb_create_room(),public.qb_join_room(text,text),public.qb_roster(uuid,uuid),public.qb_host_action(uuid,uuid,text),public.qb_buzz(uuid,uuid,integer,integer) to anon, authenticated;
commit;
