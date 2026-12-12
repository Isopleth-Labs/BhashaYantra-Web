-- Arena Omega private, unranked rooms. Apply first only to the isolated QA project.
begin;
create schema arena;
revoke all on schema arena from public, anon, authenticated;

create table arena.passages (
  id text primary key,
  language text not null check (language in ('english','hindi')),
  version integer not null check (version > 0),
  body text not null check (char_length(body) between 25 and 600),
  body_hash text not null check (body_hash = encode(sha256(convert_to(body, 'UTF8')), 'hex'))
);

insert into arena.passages(id,language,version,body,body_hash)
select id, language, version, body, encode(sha256(convert_to(body,'UTF8')),'hex') from (values
  ('arena-en-1','english',1,'A lantern at the station shines until the last train leaves. On the platform we practise each line slowly, then read it once again.'),
  ('arena-hi-1','hindi',1,'सुबह स्टेशन पर एक लालटेन जलती है। हम अपनी किताब खोलते हैं और हर पंक्ति ध्यान से पढ़ते हैं। फिर शांत मन से दोबारा लिखते हैं।')
) as seed(id,language,version,body);

create table arena.rooms (
  id uuid primary key default gen_random_uuid(),
  invitation uuid unique not null default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  passage_id text not null references arena.passages(id),
  mode text not null check (mode in ('friend','duel','quick')),
  capacity integer not null check (capacity between 2 and 4),
  revision bigint not null default 0,
  start_at timestamptz,
  deadline timestamptz,
  cancelled boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default (clock_timestamp() + interval '15 minutes')
);

create table arena.players (
  room_id uuid not null references arena.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  seat integer not null check (seat between 1 and 4),
  ready boolean not null default false,
  sequence integer not null default 0 check (sequence >= 0),
  prefix_length integer not null default 0 check (prefix_length >= 0),
  progress_at timestamptz,
  finished_at timestamptz,
  finish_key uuid,
  left_at timestamptz,
  primary key (room_id,user_id),
  unique (room_id,seat)
);

create table arena.admission (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_action_at timestamptz not null
);

create index arena_room_expiry on arena.rooms(expires_at);
create index arena_players_actor on arena.players(user_id) where left_at is null;
alter table arena.rooms enable row level security;
alter table arena.players enable row level security;
alter table arena.passages enable row level security;
alter table arena.admission enable row level security;
revoke all on all tables in schema arena from public, anon, authenticated;

create function arena.actor() returns uuid
language plpgsql stable set search_path = '' as $$
declare actor_id uuid := auth.uid();
begin
  if actor_id is null then raise exception 'Sign in to race' using errcode = '42501'; end if;
  return actor_id;
end;
$$;

create function arena.state(p_room arena.rooms, p_now timestamptz) returns text
language sql stable set search_path = '' as $$
  select case
    when p_room.cancelled then 'cancelled'
    when p_room.start_at is not null and not exists (
      select 1 from arena.players p where p.room_id = p_room.id and p.left_at is null and p.finished_at is null
    ) then 'finished'
    when p_room.expires_at <= p_now or p_room.deadline <= p_now then 'expired'
    when p_room.start_at <= p_now then 'running'
    when p_room.start_at > p_now then 'countdown'
    when (select count(*) from arena.players p where p.room_id = p_room.id and p.left_at is null) >= 2
      and not exists (select 1 from arena.players p where p.room_id = p_room.id and p.left_at is null and not p.ready)
      then 'ready'
    else 'waiting'
  end;
$$;

create function arena.assert_member(p_room uuid, p_actor uuid) returns void
language plpgsql stable set search_path = '' as $$
begin
  if not exists(select 1 from arena.players p where p.room_id=p_room and p.user_id=p_actor and p.left_at is null)
  then raise exception 'Room is unavailable' using errcode = '42501'; end if;
end;
$$;

create function arena.snapshot(p_room uuid, p_actor uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare
  r arena.rooms;
  now_at timestamptz := clock_timestamp();
  phase text;
begin
  perform arena.assert_member(p_room,p_actor);
  select * into strict r from arena.rooms where id=p_room;
  phase := arena.state(r,now_at);
  return (
    select jsonb_build_object(
      'id',r.id, 'revision',r.revision, 'state',phase, 'serverNow',now_at, 'mode',r.mode,
      'startsAt',r.start_at, 'deadline',r.deadline, 'maxPlayers',r.capacity,
      'owner',r.owner_id=p_actor,
      'invitation',case when r.owner_id=p_actor and r.mode <> 'quick' and phase in ('waiting','ready') then r.invitation else null end,
      'passage',jsonb_build_object('id',a.id,'language',a.language,'version',a.version,'hash',a.body_hash,
        'length',char_length(a.body),
        'text',case when phase in ('running','finished') then a.body else null end),
      'players',(select coalesce(jsonb_agg(jsonb_build_object(
        'seat',q.seat,'you',q.user_id=p_actor,'ready',q.ready,'sequence',q.sequence,'progress',q.prefix_length,
        'finishedAt',q.finished_at,'left',q.left_at is not null,
        'position',case when q.finished_at is not null then
          1+(select count(*) from arena.players p where p.room_id=r.id and (p.finished_at,p.seat)<(q.finished_at,q.seat)) end
      ) order by q.seat),'[]'::jsonb) from arena.players q where q.room_id=r.id)
    ) from arena.passages a where a.id=r.passage_id
  );
end;
$$;

create function arena.changed(p_room uuid) returns void
language plpgsql set search_path = '' as $$
declare revision_number bigint;
begin
  update arena.rooms set revision=revision+1 where id=p_room returning revision into strict revision_number;
  -- Clients reload their member-checked snapshot. Broadcast is a notification, never score authority.
  perform realtime.send(jsonb_build_object('revision',revision_number), 'change', 'arena:'||p_room::text, true);
end;
$$;

create function arena.admit(p_actor uuid) returns void
language plpgsql set search_path = '' as $$
begin
  insert into arena.admission as limits (user_id,last_action_at) values (p_actor,clock_timestamp())
  on conflict(user_id) do update set last_action_at=excluded.last_action_at
    where limits.last_action_at <= excluded.last_action_at-interval '750 milliseconds';
  if not found then raise exception 'Try again shortly' using errcode = 'PT429'; end if;
end;
$$;

create function public.arena_can_listen(p_topic text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from arena.players p join arena.rooms r on r.id=p.room_id
    where p.user_id=auth.uid() and p.left_at is null and r.expires_at>statement_timestamp()
      and 'arena:'||r.id::text=p_topic
  );
$$;
revoke all on function public.arena_can_listen(text) from public, anon;
grant execute on function public.arena_can_listen(text) to authenticated;
create policy arena_members_receive on realtime.messages for select to authenticated
  using (extension = 'broadcast' and public.arena_can_listen(realtime.topic()));

create function public.arena_room(p_room uuid) returns jsonb
language sql security definer set search_path = '' as $$
  select arena.snapshot(p_room,arena.actor());
$$;
revoke all on function public.arena_room(uuid) from public, anon;
grant execute on function public.arena_room(uuid) to authenticated;

create function public.arena_enter(p_mode text, p_language text, p_invitation uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid := arena.actor();
  r arena.rooms;
  code text;
  seat_number integer;
begin
  if p_mode is null or p_mode not in ('friend','duel','quick','join') then
    raise exception 'Invalid room mode' using errcode = '22023';
  end if;
  perform arena.admit(actor_id);
  -- Serializes global admission and Quick Race matching. Progress only locks its own room.
  perform pg_advisory_xact_lock(6020611);
  delete from arena.rooms where expires_at < clock_timestamp()-interval '1 day';
  if p_mode = 'join' then
    select * into r from arena.rooms where invitation=p_invitation and mode in ('friend','duel') for update;
    if not found then raise exception 'Room is unavailable' using errcode = '42501'; end if;
    if exists (select 1 from arena.players where room_id=r.id and user_id=actor_id and left_at is null) then
      return arena.snapshot(r.id,actor_id);
    end if;
    if arena.state(r,clock_timestamp()) not in ('waiting','ready') then
      raise exception 'Room is unavailable' using errcode = '42501';
    end if;
  else
    select * into r from arena.rooms r0 where mode=p_mode and exists (
      select 1 from arena.players p where p.room_id=r0.id and p.user_id=actor_id and p.left_at is null
    )
      and expires_at>clock_timestamp() and not cancelled
      and arena.state(r0,clock_timestamp()) in ('waiting','ready') limit 1 for update;
    if found then return arena.snapshot(r.id,actor_id); end if;
    select id into code from arena.passages where language=p_language order by id limit 1;
    if code is null then raise exception 'Unsupported race language' using errcode='22023'; end if;
    if p_mode='quick' then
      select r0.* into r from arena.rooms r0
      where mode='quick' and passage_id=code and not cancelled and start_at is null
        and expires_at>clock_timestamp()
        and (select count(*) from arena.players p where p.room_id=r0.id)<r0.capacity
      order by created_at limit 1 for update;
    end if;
  end if;
  if (select count(*) from arena.players p join arena.rooms r0 on r0.id=p.room_id
      where p.user_id=actor_id and p.left_at is null and arena.state(r0,clock_timestamp()) in ('waiting','ready','countdown','running')) >= 2 then
    raise exception 'Leave an active room before joining another' using errcode='PT429';
  end if;
  if r.id is null then
    if (select count(*) from arena.rooms r0 where arena.state(r0,clock_timestamp()) in ('waiting','ready','countdown','running')) >= 10 then
      raise exception 'All rooms are full' using errcode='PT429';
    end if;
    insert into arena.rooms(owner_id,passage_id,mode,capacity)
      values(actor_id,code,p_mode,case when p_mode='friend' then 4 else 2 end)
      returning * into r;
  end if;
  select slot into seat_number from generate_series(1,r.capacity) as slot
    where not exists(select 1 from arena.players where room_id=r.id and seat=slot)
    order by slot limit 1;
  if seat_number is null then raise exception 'Room is full' using errcode='PT409'; end if;
  insert into arena.players(room_id,user_id,seat) values(r.id,actor_id,seat_number);
  perform arena.changed(r.id);
  return arena.snapshot(r.id,actor_id);
end;
$$;
revoke all on function public.arena_enter(text,text,uuid) from public, anon;
grant execute on function public.arena_enter(text,text,uuid) to authenticated;

create function public.arena_lobby(p_room uuid,p_action text,p_ready boolean default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid := arena.actor();
  r arena.rooms;
  phase text;
  start_time timestamptz;
begin
  perform arena.assert_member(p_room,actor_id);
  select * into strict r from arena.rooms where id=p_room for update;
  perform arena.assert_member(p_room,actor_id);
  phase:=arena.state(r,clock_timestamp());
  if p_action='leave' then
    if r.start_at is null then
      if r.owner_id=actor_id then update arena.rooms set cancelled=true where id=p_room; end if;
      delete from arena.players where room_id=p_room and user_id=actor_id;
    else
      update arena.players set left_at=clock_timestamp() where room_id=p_room and user_id=actor_id;
    end if;
    perform arena.changed(p_room);
    return jsonb_build_object('left',true);
  end if;
  if p_action='ready' and phase in ('waiting','ready') and p_ready is not null then
    update arena.players set ready=p_ready where room_id=p_room and user_id=actor_id and ready is distinct from p_ready;
    if not found then return arena.snapshot(p_room,actor_id); end if;
  elsif p_action='start' and phase='ready' and r.owner_id=actor_id then
    null;
  else
    raise exception 'Lobby action unavailable' using errcode='PT409';
  end if;
  if p_action='start' or (r.mode='quick' and arena.state(r,clock_timestamp())='ready') then
    perform pg_advisory_xact_lock(6020612);
    if (select count(*) from arena.rooms r0 where arena.state(r0,clock_timestamp()) in ('countdown','running')) >= 3 then
      raise exception 'Race capacity reached' using errcode='PT429';
    end if;
    start_time:=clock_timestamp()+interval '4 seconds';
    update arena.rooms set start_at=start_time, deadline=start_time+interval '2 minutes',
      expires_at=greatest(expires_at,start_time+interval '10 minutes') where id=p_room;
  end if;
  perform arena.changed(p_room);
  return arena.snapshot(p_room,actor_id);
end;
$$;
revoke all on function public.arena_lobby(uuid,text,boolean) from public, anon;
grant execute on function public.arena_lobby(uuid,text,boolean) to authenticated;

create function public.arena_progress(p_room uuid,p_sequence integer,p_prefix integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid := arena.actor();
  r arena.rooms;
  p arena.players;
  observed_at timestamptz;
  length_limit integer;
begin
  perform arena.assert_member(p_room,actor_id);
  select * into strict r from arena.rooms where id=p_room for update;
  select * into strict p from arena.players where room_id=p_room and user_id=actor_id and left_at is null;
  observed_at:=clock_timestamp();
  if arena.state(r,observed_at)<>'running' or p.finished_at is not null then
    raise exception 'Race is not accepting progress' using errcode='PT409'; end if;
  if p_sequence is distinct from p.sequence+1 then
    raise exception 'Progress is out of order' using errcode='PT409'; end if;
  if p.progress_at is not null and observed_at-p.progress_at < interval '750 milliseconds' then
    raise exception 'Progress update is too frequent' using errcode='PT429'; end if;
  select char_length(body) into strict length_limit from arena.passages where id=r.passage_id;
  if p_prefix is null or p_prefix<0 or p_prefix>length_limit
    or p_prefix > extract(epoch from observed_at-r.start_at)*45+4 then
    raise exception 'Progress is outside race limits' using errcode='22023'; end if;
  update arena.players set sequence=p_sequence,prefix_length=p_prefix,progress_at=observed_at where room_id=p_room and user_id=actor_id;
  perform arena.changed(p_room);
  return arena.snapshot(p_room,actor_id);
end;
$$;
revoke all on function public.arena_progress(uuid,integer,integer) from public, anon;
grant execute on function public.arena_progress(uuid,integer,integer) to authenticated;

create function public.arena_finish(p_room uuid,p_finish_key uuid,p_text text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid := arena.actor();
  r arena.rooms;
  p arena.players;
  passage_body text;
  observed_at timestamptz;
begin
  perform arena.assert_member(p_room,actor_id);
  select * into strict r from arena.rooms where id=p_room for update;
  select * into strict p from arena.players where room_id=p_room and user_id=actor_id and left_at is null;
  if p.finished_at is not null and p_finish_key = p.finish_key then return arena.snapshot(p_room,actor_id); end if;
  observed_at:=clock_timestamp();
  if arena.state(r,observed_at)<>'running' or p.finished_at is not null then
    raise exception 'Race is not accepting submissions' using errcode='PT409'; end if;
  if p_finish_key is null or p_text is null or octet_length(p_text)>2400 then
    raise exception 'Invalid race finalization' using errcode='22023'; end if;
  select body into strict passage_body from arena.passages where id=r.passage_id;
  if normalize(p_text,NFC)<>normalize(passage_body,NFC) or p.sequence<2
    or p.prefix_length<char_length(passage_body)/2
    or extract(epoch from observed_at-r.start_at) < greatest(2,char_length(passage_body)/45.0) then
    raise exception 'Submission does not satisfy race rules' using errcode='22023';
  end if;
  update arena.players set finished_at=observed_at, finish_key=p_finish_key,prefix_length=char_length(passage_body)
    where room_id=p_room and user_id=actor_id;
  perform arena.changed(p_room);
  return arena.snapshot(p_room,actor_id);
end;
$$;
revoke all on function public.arena_finish(uuid,uuid,text) from public, anon;
grant execute on function public.arena_finish(uuid,uuid,text) to authenticated;

revoke execute on all functions in schema arena from public, anon, authenticated;
-- Reuse membership and rules in a fresh room. The original result remains immutable.
alter table arena.rooms add column next_room_id uuid references arena.rooms(id) on delete set null;

create function public.arena_rematch(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid := arena.actor();
  old_room arena.rooms;
  next_id uuid;
  owner_for_next uuid;
begin
  perform arena.admit(actor_id);
  perform pg_advisory_xact_lock(6020611);
  perform arena.assert_member(p_room,actor_id);
  select * into strict old_room from arena.rooms where id=p_room for update;
  perform arena.assert_member(p_room,actor_id);
  if old_room.next_room_id is not null then return arena.snapshot(old_room.next_room_id,actor_id); end if;
  if arena.state(old_room,clock_timestamp()) not in ('finished','expired') or old_room.start_at is null then
    raise exception 'Rematch is unavailable' using errcode='PT409';
  end if;
  if (select count(*) from arena.players where room_id=p_room and left_at is null)<2 then
    raise exception 'Rematch needs two participants' using errcode='PT409';
  end if;
  if (select count(*) from arena.rooms r where arena.state(r,clock_timestamp()) in ('waiting','ready','countdown','running')) >= 10
    or exists (
      select 1 from arena.players original where original.room_id=p_room and original.left_at is null
      and (select count(*) from arena.players member join arena.rooms r on r.id=member.room_id
           where member.user_id=original.user_id and member.left_at is null
             and arena.state(r,clock_timestamp()) in ('waiting','ready','countdown','running')) >= 2
    ) then raise exception 'Rematch capacity reached' using errcode='PT429'; end if;
  select user_id into strict owner_for_next from arena.players where room_id=p_room and left_at is null
    order by (user_id=old_room.owner_id) desc,seat limit 1;
  insert into arena.rooms(owner_id,passage_id,mode,capacity)
    values(owner_for_next,old_room.passage_id,old_room.mode,old_room.capacity) returning id into next_id;
  insert into arena.players(room_id,user_id,seat)
    select next_id,user_id,seat from arena.players where room_id=p_room and left_at is null;
  update arena.rooms set next_room_id=next_id where id=p_room;
  perform arena.changed(p_room);
  return arena.snapshot(next_id,actor_id);
end;
$$;
revoke all on function public.arena_rematch(uuid) from public, anon;
grant execute on function public.arena_rematch(uuid) to authenticated;

commit;
