-- QuizBoard v0.7. Run after supabase.sql and supabase-final-answers.sql.
-- Idempotent; private point amounts and answers stay out of Realtime.
begin;
alter table public.qb_state add column if not exists early integer[] not null default '{}';
alter table public.qb_state add column if not exists final_wagered integer[] not null default '{}';
alter table public.qb_state add column if not exists final_limits jsonb not null default '{}';
alter table public.qb_state drop constraint if exists qb_state_phase_check;
alter table public.qb_state add constraint qb_state_phase_check check (phase in ('lobby','closed','waiting','open','locked','final_wager','final_open','final_closed','ended'));
create table if not exists quizboard_private.final_wagers (
 room_id uuid not null,
 slot integer not null,
 amount integer not null check (amount>=0),
 primary key(room_id,slot),
 foreign key(room_id,slot) references quizboard_private.players(room_id,slot) on delete cascade
);
alter table quizboard_private.final_wagers enable row level security;
revoke all on quizboard_private.final_wagers from public,anon,authenticated;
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
 when 'prepare' then
   if s.phase not in ('closed','locked','open','waiting') then raise exception 'Cannot prepare a clue now'; end if;
   update public.qb_state set phase='waiting',epoch=epoch+1,winner=null,blocked='{}',early='{}',deadline=null,version=version+1 where id=p_id;
 when 'open' then
   if s.phase='lobby' then raise exception 'Start the game first'; end if;
   if s.phase='waiting' then
    update public.qb_state set phase='open',winner=null,deadline=clock_timestamp()+interval '20 seconds',version=version+1 where id=p_id;
   elsif s.phase='closed' then
    update public.qb_state set phase='open',epoch=epoch+1,winner=null,blocked='{}',early='{}',deadline=clock_timestamp()+interval '20 seconds',version=version+1 where id=p_id;
   else raise exception 'Prepare a clue first'; end if;
 when 'retry' then
   if s.phase<>'locked' then raise exception 'No buzz to retry'; end if;
   update public.qb_state set phase='open',blocked=array_append(blocked,winner),winner=null,deadline=clock_timestamp()+interval '20 seconds',version=version+1 where id=p_id;
 when 'stop' then
   if s.phase in ('open','waiting','locked') then update public.qb_state set phase='closed',deadline=null,version=version+1 where id=p_id; end if;
 when 'close' then
   update public.qb_state set phase='closed',winner=null,deadline=null,version=version+1 where id=p_id;
 when 'end' then
   update public.qb_state set phase='ended',winner=null,deadline=null,version=version+1 where id=p_id;
 else raise exception 'Unknown host action';
 end case;
 select * into s from public.qb_state where id=p_id;
 return to_jsonb(s);
end $$;

create or replace function public.qb_buzz_v2(p_id uuid,p_token uuid,p_epoch integer,p_slot integer,p_early boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.qb_state;
begin
 if not exists(select 1 from quizboard_private.players p join quizboard_private.rooms r on r.id=p.room_id where p.room_id=p_id and p.slot=p_slot and p.token=p_token and r.expires_at>now())
 and not exists(select 1 from quizboard_private.rooms r join quizboard_private.players p on p.room_id=r.id where r.id=p_id and r.host_token=p_token and p.slot=p_slot and r.expires_at>now()) then
   raise exception 'Invalid player session';
 end if;
 -- Both phone and keyboard requests contend on the same row.
 select * into s from public.qb_state where id=p_id for update;
 if s.epoch=p_epoch and s.phase in ('waiting','open','locked') and (s.phase='waiting' or p_early) and s.winner is distinct from p_slot and not (p_slot=any(s.blocked)) then
   update public.qb_state set early=array_append(early,p_slot),blocked=array_append(blocked,p_slot),version=version+1 where id=p_id returning * into s;
 elsif s.phase='open' and s.epoch=p_epoch and s.deadline>clock_timestamp() and not (p_slot=any(s.blocked)) then
   update public.qb_state set phase='locked',winner=p_slot,version=version+1 where id=p_id returning * into s;
 end if;
 return to_jsonb(s);
end $$;


create or replace function public.qb_final_wager_open(p_id uuid,p_token uuid,p_limits jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare s public.qb_state; limits jsonb;
begin
 if not exists(select 1 from quizboard_private.rooms where id=p_id and host_token=p_token and expires_at>now()) then raise exception 'Invalid or expired host session'; end if;
 select * into s from public.qb_state where id=p_id for update;
 if s.phase='final_wager' then return to_jsonb(s); end if;
 if s.phase not in ('closed','locked') then raise exception 'Final challenge cannot start in this phase'; end if;
 if jsonb_typeof(p_limits)<>'object' then raise exception 'Invalid score limits'; end if;
 select coalesce(jsonb_object_agg(slot::text,greatest(0,coalesce((p_limits->>slot::text)::integer,0))),'{}'::jsonb) into limits from quizboard_private.players where room_id=p_id;
 if exists(select 1 from quizboard_private.final_wagers where room_id=p_id) or exists(select 1 from quizboard_private.final_answers where room_id=p_id) then raise exception 'Final already started'; end if;
 update public.qb_state set phase='final_wager',epoch=epoch+1,winner=null,blocked='{}',early='{}',deadline=null,final_wagered='{}',final_submitted='{}',final_limits=limits,version=version+1 where id=p_id returning * into s;
 return to_jsonb(s);
end $$;
create or replace function public.qb_final_wager(p_id uuid,p_token uuid,p_slot integer,p_amount integer) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare s public.qb_state; limit_points integer;
begin
 if not exists(select 1 from quizboard_private.players p join quizboard_private.rooms r on r.id=p.room_id where p.room_id=p_id and p.slot=p_slot and p.token=p_token and r.expires_at>now()) then raise exception 'Invalid or expired player session'; end if;
 select * into s from public.qb_state where id=p_id for update;
 if exists(select 1 from quizboard_private.final_wagers where room_id=p_id and slot=p_slot) then return to_jsonb(s); end if;
 if s.phase<>'final_wager' then raise exception 'Point amounts are locked'; end if;
 limit_points:=coalesce((s.final_limits->>p_slot::text)::integer,0);
 if p_amount is null or p_amount<0 or p_amount>limit_points then raise exception 'Enter a whole point amount between 0 and %',limit_points; end if;
 insert into quizboard_private.final_wagers(room_id,slot,amount) values(p_id,p_slot,p_amount);
 update public.qb_state set final_wagered=array_append(final_wagered,p_slot),version=version+1 where id=p_id returning * into s;
 return to_jsonb(s);
end $$;
create or replace function public.qb_final_begin(p_id uuid,p_token uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare s public.qb_state;
begin
 if not exists(select 1 from quizboard_private.rooms where id=p_id and host_token=p_token and expires_at>now()) then raise exception 'Invalid or expired host session'; end if;
 select * into s from public.qb_state where id=p_id for update;
 if s.phase='final_open' then return to_jsonb(s); end if;
 if s.phase<>'final_wager' then raise exception 'Point entry is not open'; end if;
 if exists(select 1 from quizboard_private.players p where p.room_id=p_id and not exists(select 1 from quizboard_private.final_wagers w where w.room_id=p_id and w.slot=p.slot)) then raise exception 'Every player must lock a point amount first'; end if;
 update public.qb_state set phase='final_open',version=version+1 where id=p_id returning * into s;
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
 if not exists(select 1 from quizboard_private.final_wagers where room_id=p_id and slot=p_slot) then raise exception 'Lock a point amount first'; end if;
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
 select coalesce(jsonb_agg(jsonb_build_object('slot',w.slot,'answer',a.answer,'amount',w.amount) order by w.slot),'[]'::jsonb)
   into responses from quizboard_private.final_wagers w left join quizboard_private.final_answers a on a.room_id=w.room_id and a.slot=w.slot where w.room_id=p_id;
 return jsonb_build_object('state',to_jsonb(s),'responses',responses);
end $$;


revoke all on function public.qb_buzz_v2(uuid,uuid,integer,integer,boolean),public.qb_final_wager_open(uuid,uuid,jsonb),public.qb_final_wager(uuid,uuid,integer,integer),public.qb_final_begin(uuid,uuid) from public,anon,authenticated;
grant execute on function public.qb_buzz_v2(uuid,uuid,integer,integer,boolean),public.qb_final_wager_open(uuid,uuid,jsonb),public.qb_final_wager(uuid,uuid,integer,integer),public.qb_final_begin(uuid,uuid) to anon,authenticated;
commit;
