-- Stable, room-bound rules for unranked Arena transcription.
begin;

alter table arena.rooms
  add column challenge jsonb,
  add column challenge_hash text,
  add column protocol smallint not null default 1 check (protocol in (1, 2));

create function arena.bind_challenge() returns trigger
language plpgsql set search_path = '' as $$
declare passage arena.passages;
begin
  if tg_op = 'UPDATE' and old.challenge is not null then
    if (old.id,old.passage_id,old.mode,old.protocol,old.challenge,old.challenge_hash)
        is distinct from (new.id,new.passage_id,new.mode,new.protocol,new.challenge,new.challenge_hash)
        or (old.start_at is not null and (old.start_at,old.deadline) is distinct from (new.start_at,new.deadline)) then
      raise exception 'The agreed challenge is immutable' using errcode='23514';
    end if;
    return new;
  end if;
  select * into strict passage from arena.passages where id=new.passage_id;
  new.challenge := jsonb_build_object(
    'protocol',new.protocol,'room',new.id,'mode',new.mode,'language',passage.language,
    'script',case passage.language when 'english' then 'Latn' when 'hindi' then 'Deva' end,
    'passageId',passage.id,'corpusVersion',passage.version,'passageHash',passage.body_hash,
    'category','transcription','difficulty','fixed-passage','normalization','NFC',
    'inputPolicy','native-committed-text','scorePolicy','exact-server-receipt-v1',
    'progressUnit','unicode-scalar','durationSeconds',120,'ranked',false);
  new.challenge_hash := encode(sha256(convert_to(new.challenge::text,'UTF8')),'hex');
  return new;
end;
$$;
revoke all on function arena.bind_challenge() from public, anon, authenticated;
create trigger bind_challenge before insert or update of id,passage_id,mode,protocol,challenge,challenge_hash,start_at,deadline
  on arena.rooms for each row execute function arena.bind_challenge();

update arena.rooms set protocol=1;
alter table arena.rooms alter column protocol set default 2,
  alter column challenge set not null, alter column challenge_hash set not null;

create function arena.preserve_passage_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new is distinct from old then
    raise exception 'Insert a new versioned passage instead of editing a published one' using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function arena.preserve_passage_version() from public, anon, authenticated;
create trigger preserve_passage_version before update on arena.passages
  for each row execute function arena.preserve_passage_version();

alter function arena.snapshot(uuid,uuid) rename to snapshot_v1;
create function arena.snapshot(p_room uuid,p_actor uuid) returns jsonb
language plpgsql set search_path = '' as $$
begin
  perform arena.assert_member(p_room,p_actor);
  return (select arena.snapshot_v1(p_room,p_actor) ||
         jsonb_build_object('challenge',r.challenge,'challengeHash',r.challenge_hash)
  from arena.rooms r where r.id=p_room);
end;
$$;
revoke all on function arena.snapshot(uuid,uuid) from public, anon, authenticated;

alter function public.arena_finish(uuid,uuid,text) set schema arena;
revoke all on function arena.arena_finish(uuid,uuid,text) from public, anon, authenticated;

create function public.arena_finish(p_room uuid,p_finish_key uuid,p_text text,p_challenge_hash text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r arena.rooms;
begin
  perform arena.assert_member(p_room,arena.actor());
  select * into strict r from arena.rooms where id=p_room;
  if (r.protocol=2 or p_challenge_hash is not null) and p_challenge_hash is distinct from r.challenge_hash then
    raise exception 'Refresh the race rules before submitting' using errcode='PT412';
  end if;
  return arena.arena_finish(p_room,p_finish_key,p_text);
end;
$$;
revoke all on function public.arena_finish(uuid,uuid,text,text) from public, anon;
grant execute on function public.arena_finish(uuid,uuid,text,text) to authenticated;

notify pgrst, 'reload schema';
commit;
