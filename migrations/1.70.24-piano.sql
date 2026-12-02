begin;
create table if not exists public.piano_jobs (
 id text primary key check(id ~ '^[0-9a-f]{64}$'), filename text not null,
 state text not null default 'queued' check(state in ('queued','analyzing','generating','validating','published','failed','cancelled')),
 attempts int not null default 0, lease uuid, expires_at timestamptz,
 ready_at timestamptz not null default now(), created_at timestamptz not null default now(), error text, report jsonb
);
create index if not exists piano_jobs_queue on public.piano_jobs(ready_at) where state='queued';
create table if not exists public.piano_songs (
 id text primary key references public.piano_jobs, revision uuid not null, metadata jsonb not null,
 visible boolean not null default true, published_at timestamptz not null default now()
);
create table if not exists public.piano_beatmaps (
 song_id text references public.piano_songs, revision uuid not null, difficulty text not null check(difficulty in ('easy','normal','hard')),
 chart jsonb not null, primary key(song_id,revision,difficulty)
);
alter table public.piano_jobs enable row level security;
alter table public.piano_songs enable row level security;
alter table public.piano_beatmaps enable row level security;
revoke all on public.piano_jobs,public.piano_songs,public.piano_beatmaps from public, anon, authenticated;
grant select on public.piano_songs, public.piano_beatmaps to anon, authenticated;
grant select on public.piano_jobs to authenticated;
grant all on public.piano_jobs,public.piano_songs,public.piano_beatmaps to service_role;
drop policy if exists piano_admin_jobs on public.piano_jobs;
create policy piano_admin_jobs on public.piano_jobs for select to authenticated using(public.is_game_admin());
drop policy if exists piano_visible on public.piano_songs;
create policy piano_visible on public.piano_songs for select using(visible);
drop policy if exists piano_charts on public.piano_beatmaps;
create policy piano_charts on public.piano_beatmaps for select using(exists(select 1 from public.piano_songs s where s.id=song_id and s.revision=piano_beatmaps.revision));
insert into storage.buckets(id,name,public) values ('piano-audio','piano-audio',false) on conflict(id) do nothing;
drop policy if exists piano_upload on storage.objects;
create policy piano_upload on storage.objects for insert to authenticated with check(bucket_id='piano-audio' and public.is_game_admin() and name ~ '^[0-9a-f]{64}\.mp3$');
drop policy if exists piano_stream on storage.objects;
create policy piano_stream on storage.objects for select using(bucket_id='piano-audio' and exists(select 1 from public.piano_songs s where name=s.id||'.mp3' or name=s.id||'.jpg'));
alter table piano_jobs add column if not exists rights text not null default 'allowed' check(rights in ('allowed','review','blocked'));
alter table piano_jobs add column if not exists overrides jsonb not null default '{}';
drop policy if exists piano_admin_stream on storage.objects;
create policy piano_admin_stream on storage.objects for select to authenticated using(bucket_id='piano-audio' and public.is_game_admin());
create or replace function public.piano_editor(h text,edits jsonb,rights_state text) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if public.is_game_admin() is not true then raise exception 'Admin required';end if;
 if rights_state not in ('allowed','review','blocked') or jsonb_typeof(edits) is distinct from 'object' or (edits-array['artist','title','album'])<>'{}'::jsonb or length(edits::text)>3000 then raise exception 'Invalid metadata';end if;
 update piano_jobs set rights=rights_state,overrides=overrides||edits where id=h;
 update piano_songs set metadata=metadata||edits,visible=case when rights_state='allowed' then visible else false end where id=h;
end $$;
create or replace function public.piano_admin_info() returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if public.is_game_admin() is not true then raise exception 'Admin required';end if;
 return jsonb_build_object('bytes',(select coalesce(sum((o.metadata->>'size')::bigint),0) from storage.objects o where bucket_id='piano-audio'),'songs',(select coalesce(jsonb_object_agg(id,jsonb_build_object('title',metadata->>'title','artist',metadata->>'artist','album',metadata->>'album','bpm',metadata->>'bpm','visible',visible)),'{}') from piano_songs));
end $$;
revoke all on function public.piano_editor(text,jsonb,text),public.piano_admin_info() from public,anon,authenticated;
grant execute on function public.piano_editor(text,jsonb,text),public.piano_admin_info() to authenticated;
create or replace function public.piano_manage(h text, action text, filename text default '') returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if public.is_game_admin() is not true then raise exception 'Admin required'; end if;
 case action
 when 'queue' then
 if not exists(select 1 from storage.objects o where o.bucket_id='piano-audio' and o.name=h||'.mp3') then raise exception 'Audio missing'; end if;
 insert into piano_jobs(id,filename) values(h,left(filename,500)) on conflict do nothing;
 when 'retry' then update piano_jobs set state='queued',attempts=0,error=null,ready_at=now(),lease=null where id=h and state in ('published','failed','cancelled');
 when 'cancel' then update piano_jobs set state='cancelled',lease=null where id=h and state in ('queued','analyzing','generating','validating');
 when 'hide' then update piano_songs set visible=false where id=h;
 when 'show' then update piano_songs set visible=true where id=h and exists(select 1 from piano_jobs where id=h and rights='allowed');
 else raise exception 'Unknown action';end case;
end $$;
create table if not exists public.piano_config (
 id boolean primary key default true check(id), confidence numeric not null default .12 check(confidence between .05 and .95),
 density numeric not null default 1 check(density between .65 and 1.25), retry_limit int not null default 3 check(retry_limit between 1 and 6),
 last_heartbeat timestamptz,generator_version text not null default '1.0.0'
);
insert into public.piano_config(id) values(true) on conflict do nothing;
alter table public.piano_config enable row level security;
revoke all on public.piano_config from public,anon,authenticated;
grant select on public.piano_config to authenticated;
grant update(confidence,density,retry_limit) on public.piano_config to authenticated;
grant all on public.piano_config to service_role;
drop policy if exists piano_config_admin on public.piano_config;
create policy piano_config_admin on public.piano_config to authenticated using(public.is_game_admin()) with check(public.is_game_admin());
create or replace function public.piano_claim() returns setof public.piano_jobs language plpgsql security definer set search_path=public,pg_temp as $$
begin
 update piano_config set last_heartbeat=now() where last_heartbeat is null or last_heartbeat<now()-interval '20 seconds';
 update piano_jobs set state='failed',lease=null,error='Lease expired' where state in ('analyzing','generating','validating') and expires_at<now() and attempts>=(select retry_limit from piano_config);
 return query with picked as (select id from piano_jobs where (state='queued' and ready_at<=now()) or (state in ('analyzing','generating','validating') and expires_at<now() and attempts<(select retry_limit from piano_config)) order by ready_at for update skip locked limit 1)
 update piano_jobs j set state='analyzing',attempts=attempts+1,lease=gen_random_uuid(),expires_at=now()+interval '90 seconds' from picked where j.id=picked.id returning j.*;
end $$;
create or replace function public.piano_step(h text,t uuid,stage text,detail text default null) returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if stage not in ('heartbeat','generating','validating','retry','failed') then raise exception 'Invalid stage';end if;
 update piano_jobs set state=case when stage='heartbeat' then state when stage='retry' then case when attempts<(select retry_limit from piano_config) then 'queued' else 'failed' end else stage end,
 expires_at=now()+interval '90 seconds',ready_at=case when stage='retry' then now()+make_interval(secs=>power(2,attempts)::int*10) else ready_at end,
 lease=case when stage in ('failed','retry') then null else t end,error=left(detail,600)
 where id=h and lease=t and expires_at>now();
 return found;
end $$;
create or replace function public.piano_reject(h text,t uuid,quality jsonb) returns void language plpgsql security definer set search_path=public,pg_temp as $$ 
begin
 update piano_jobs set state='failed',lease=null,report=quality,error=left((quality->'errors')::text,600)
 where id=h and lease=t and expires_at>now();
 if not found then raise exception 'Lease expired';end if;
end $$;
revoke all on function public.piano_reject(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.piano_reject(text,uuid,jsonb) to service_role;
create or replace function public.piano_publish(h text,t uuid,meta jsonb,charts jsonb,quality jsonb) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 perform 1 from piano_jobs where id=h and lease=t and state='validating' and expires_at>now() for update;
 if not found then raise exception 'Lease expired';end if;
 if (quality->>'passed') is distinct from 'true' or jsonb_typeof(charts) is distinct from 'array' or jsonb_array_length(charts) is distinct from 3 or exists(select 1 from jsonb_array_elements(charts) m where m->>'audioHash' is distinct from h or jsonb_typeof(m->'notes') is distinct from 'array' or jsonb_array_length(m->'notes')=0) then raise exception 'Invalid report';end if;
 insert into piano_songs(id,revision,metadata,visible) select h,t,meta||overrides,rights='allowed' from piano_jobs where id=h on conflict(id) do update set metadata=excluded.metadata,visible=piano_songs.visible and excluded.visible,revision=t,published_at=now();
 insert into piano_beatmaps select h,t,m->>'difficulty',m from jsonb_array_elements(charts) m;
 update piano_jobs set state='published',lease=null,report=quality,error=null where id=h;
end $$;
revoke all on function public.piano_manage(text,text,text),public.piano_claim(),public.piano_step(text,uuid,text,text),public.piano_publish(text,uuid,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.piano_manage(text,text,text) to authenticated;
grant execute on function public.piano_claim(),public.piano_step(text,uuid,text,text),public.piano_publish(text,uuid,jsonb,jsonb,jsonb) to service_role;
create table if not exists public.piano_scores(
 song_id text not null,revision uuid not null,difficulty text not null,player_id uuid not null,player_name text not null,
 score int not null,accuracy numeric not null,combo int not null,updated_at timestamptz not null default now(),
 primary key(song_id,revision,difficulty,player_id),foreign key(song_id,revision,difficulty) references public.piano_beatmaps
);
alter table public.piano_scores enable row level security;
revoke all on public.piano_scores from public,anon,authenticated;
grant select on public.piano_scores to anon,authenticated;
drop policy if exists piano_current_scores on public.piano_scores;
create policy piano_current_scores on public.piano_scores for select using(exists(select 1 from piano_songs s where s.id=song_id and s.revision=piano_scores.revision));
create or replace function public.piano_score(h text,r uuid,d text,player uuid,nickname text,p int,g int,good int,miss int,combo int) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare total int; points int;
begin
 select jsonb_array_length(chart->'notes') into strict total from piano_beatmaps b join piano_songs s on s.id=b.song_id and s.revision=b.revision where s.visible and b.song_id=h and b.revision=r and b.difficulty=d;
 if p+g+good+miss is distinct from total or least(p,g,good,miss,combo)<0 or combo is null or combo>total-miss or (miss=0 and combo<>total) or length(trim(nickname)) not between 2 and 24 then raise exception 'Invalid result';end if;
 points=p*100+g*70+good*40;
 insert into piano_scores values(h,r,d,player,trim(nickname),points,points::numeric/total,combo,now())
 on conflict(song_id,revision,difficulty,player_id) do update set score=greatest(piano_scores.score,excluded.score),accuracy=greatest(piano_scores.accuracy,excluded.accuracy),combo=greatest(piano_scores.combo,excluded.combo),player_name=excluded.player_name,updated_at=now()
 where excluded.score>piano_scores.score or excluded.combo>piano_scores.combo;
end $$;
create or replace function public.piano_ranking(p_player text) returns table(id text,player_name text,score numeric,secondary numeric,"position" bigint)
language sql stable security invoker set search_path=public,pg_temp as $$
 with totals as (select player_id,(array_agg(s.player_name order by updated_at desc))[1] nickname,sum(s.score)::numeric points,max(combo)::numeric streak from piano_scores s group by player_id),
 ranked as (select *,row_number() over(order by points desc,streak desc,player_id) pos from totals)
 select player_id::text,nickname,points,streak,pos from ranked where pos<=9 or player_id::text=p_player order by pos
$$;
revoke all on function public.piano_score(text,uuid,text,uuid,text,int,int,int,int,int),public.piano_ranking(text) from public;
grant execute on function public.piano_score(text,uuid,text,uuid,text,int,int,int,int,int),public.piano_ranking(text) to anon,authenticated;
commit;
