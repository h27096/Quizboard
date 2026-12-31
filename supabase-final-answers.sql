-- QuizBoard v0.6 migration. Run AFTER supabase.sql. Safe to run again.
begin;

alter table public.qb_state add column if not exists final_submitted integer[] not null default '{}';
alter table public.qb_state drop constraint if exists qb_state_phase_check;
alter table public.qb_state add constraint qb_state_phase_check
 check (phase in ('lobby','closed','open','locked','final_open','final_closed','ended'));

-- No answers are ever stored in the public Realtime table.
create table if not exists quizboard_private.final_answers (
 room_id uuid not null,
 slot integer not null,
 answer text not null check (char_length(btrim(answer)) between 1 and 500),
 submitted_at timestamptz not null default clock_timestamp(),
 primary key (room_id,slot),
 foreign key (room_id,slot) references quizboard_private.players(room_id,slot) on delete cascade
);
alter table quizboard_private.final_answers enable row level security;
revoke all on quizboard_private.final_answers from public, anon, authenticated;

create or replace function public.qb_final_open(p_id uuid,p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.qb_state;
begin
 if not exists(select 1 from quizboard_private.rooms where id=p_id and host_token=p_token and expires_at>now()) then
   raise exception 'Invalid or expired host session';
 end if;
 select * into s from public.qb_state where id=p_id for update;
 if s.phase='final_open' then return to_jsonb(s); end if;
 if s.phase not in ('closed','locked') then raise exception 'Final challenge cannot start in this phase'; end if;
 if exists(select 1 from quizboard_private.final_answers where room_id=p_id) then
   raise exception 'Final challenge has already been started';
 end if;
 update public.qb_state set phase='final_open',epoch=epoch+1,winner=null,blocked='{}',deadline=null,final_submitted='{}',version=version+1
  where id=p_id returning * into s;
 return to_jsonb(s);
end $$;

create or replace function public.qb_final_submit(p_id uuid,p_token uuid,p_slot integer,p_answer text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.qb_state;
begin
 if not exists(select 1 from quizboard_private.players p join quizboard_private.rooms r on r.id=p.room_id
   where p.room_id=p_id and p.slot=p_slot and p.token=p_token and r.expires_at>now()) then
   raise exception 'Invalid or expired player session';
 end if;
 if p_answer is null or char_length(btrim(p_answer)) not between 1 and 500 then
   raise exception 'Enter an answer of 1–500 characters';
 end if;
 -- Submit and lock contend on the same row. A second submission never overwrites the first.
 select * into s from public.qb_state where id=p_id for update;
 if exists(select 1 from quizboard_private.final_answers where room_id=p_id and slot=p_slot) then return to_jsonb(s); end if;
 if s.phase<>'final_open' then raise exception 'Final answers are locked'; end if;
 insert into quizboard_private.final_answers(room_id,slot,answer) values(p_id,p_slot,btrim(p_answer));
 update public.qb_state set final_submitted=array_append(final_submitted,p_slot),version=version+1 where id=p_id returning * into s;
 return to_jsonb(s);
end $$;

create or replace function public.qb_final_lock(p_id uuid,p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.qb_state; responses jsonb;
begin
 if not exists(select 1 from quizboard_private.rooms where id=p_id and host_token=p_token and expires_at>now()) then
   raise exception 'Invalid or expired host session';
 end if;
 select * into s from public.qb_state where id=p_id for update;
 if s.phase='final_open' then
   update public.qb_state set phase='final_closed',version=version+1 where id=p_id returning * into s;
 elsif s.phase<>'final_closed' then raise exception 'Final challenge is not open'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('slot',a.slot,'answer',a.answer) order by a.slot),'[]'::jsonb)
   into responses from quizboard_private.final_answers a where a.room_id=p_id;
 return jsonb_build_object('state',to_jsonb(s),'responses',responses);
end $$;

revoke all on function public.qb_final_open(uuid,uuid) from public,anon,authenticated;
revoke all on function public.qb_final_submit(uuid,uuid,integer,text) from public,anon,authenticated;
revoke all on function public.qb_final_lock(uuid,uuid) from public,anon,authenticated;
grant execute on function public.qb_final_open(uuid,uuid),public.qb_final_submit(uuid,uuid,integer,text),public.qb_final_lock(uuid,uuid) to anon,authenticated;

commit;
