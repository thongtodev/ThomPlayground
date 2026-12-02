begin;
alter table public.piano_star_scores add column if not exists stage_key text not null default 'vocal';
alter table public.piano_star_scores drop constraint if exists piano_star_scores_pkey;
alter table public.piano_star_scores add primary key(song_id,revision,difficulty,stage_key,player_id);
create or replace function public.piano_save_sections(h text,r uuid,parts jsonb,previous jsonb)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare meta jsonb; chart_data jsonb; part jsonb; a int; b int; keys text[]:='{}'; k text;
begin
 if public.is_game_admin() is not true then raise exception 'Admin required';end if;
 perform 1 from piano_jobs where id=h for update;
 select metadata into strict meta from piano_songs where id=h and revision=r for update;
 if meta->>'mode' is distinct from 'full-vocal' or coalesce(meta->'sections','[]') is distinct from previous then raise exception 'Dữ liệu đã thay đổi. Mở lại bài để chỉnh.';end if;
 if jsonb_typeof(parts) is distinct from 'array' then raise exception 'Danh sách màn không hợp lệ';end if;
 select chart into strict chart_data from piano_beatmaps where song_id=h and revision=r and difficulty='vocal';
 for part in select value from jsonb_array_elements(parts) loop
   if jsonb_typeof(part->'name') is distinct from 'string' or length(trim(part->>'name')) not between 1 and 80 or jsonb_typeof(part->'startMs') is distinct from 'number' or jsonb_typeof(part->'endMs') is distinct from 'number' or part->>'startMs' !~ '^[0-9]+$' or part->>'endMs' !~ '^[0-9]+$' then raise exception 'Tên hoặc mốc không hợp lệ';end if;
   a:=(part->>'startMs')::int; b:=(part->>'endMs')::int;k:='part-'||a||'-'||b;
   if a>=b or b>(chart_data->>'durationMs')::int or k=any(keys) or not exists(select 1 from jsonb_array_elements(chart_data->'notes') n where (n->>'atMs')::int>=a and (n->>'atMs')::int<b) then raise exception 'Mốc trùng, ngoài bài hoặc không có nốt';end if;
   keys:=array_append(keys,k);
 end loop;
 update piano_jobs set overrides=overrides||jsonb_build_object('sections',parts) where id=h;
 update piano_songs set metadata=metadata||jsonb_build_object('sections',parts) where id=h;
end $$;
revoke all on function public.piano_save_sections(text,uuid,jsonb,jsonb) from public,anon;
grant execute on function public.piano_save_sections(text,uuid,jsonb,jsonb) to authenticated;

create or replace function public.piano_publish(h text,t uuid,meta jsonb,charts jsonb,quality jsonb) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 perform 1 from piano_jobs where id=h and lease=t and state='validating' and expires_at>now() for update;
 if not found then raise exception 'Lease expired';end if;
 if (quality->>'passed') is distinct from 'true' or meta->>'mode' is distinct from 'full-vocal' or charts->0->>'generatorVersion' is distinct from 'full-vocal-1' or (charts->0->>'startMs')::int is distinct from 0 or charts->0->>'difficulty' is distinct from 'vocal' or jsonb_typeof(charts) is distinct from 'array' or jsonb_array_length(charts) is distinct from 1 or exists(select 1 from jsonb_array_elements(charts) m where m->>'audioHash' is distinct from h or jsonb_typeof(m->'notes') is distinct from 'array' or jsonb_array_length(m->'notes')=0) then raise exception 'Invalid report';end if;
 insert into piano_songs(id,revision,metadata,visible) select h,t,meta||overrides,rights='allowed' from piano_jobs where id=h on conflict(id) do update set metadata=excluded.metadata,visible=piano_songs.visible and excluded.visible,revision=t,published_at=now();
 insert into piano_beatmaps select h,t,m->>'difficulty',m from jsonb_array_elements(charts) m;
 update piano_jobs set state='published',lease=null,report=quality,error=null where id=h;
end $$;

create or replace function public.piano_star_score(h text,r uuid,d text,player uuid,nickname text,p int,g int,good int,miss int,combo int) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare total int; points int; master jsonb; meta jsonb; part jsonb;
begin
 select b.chart,s.metadata into strict master,meta from piano_beatmaps b join piano_songs s on s.id=b.song_id and s.revision=b.revision where s.visible and s.id=h and s.revision=r and b.difficulty='vocal' and s.metadata->>'mode'='full-vocal';
 if d='vocal' then total:=jsonb_array_length(master->'notes');
 else
   select value into strict part from jsonb_array_elements(meta->'sections') where d='part-'||(value->>'startMs')||'-'||(value->>'endMs');
   select count(*) into total from jsonb_array_elements(master->'notes') n where (n->>'atMs')::int>=(part->>'startMs')::int and (n->>'atMs')::int<(part->>'endMs')::int;
 end if;
 if p+g+good+miss is distinct from total or least(p,g,good,miss,combo)<0 or combo is null or combo>total-miss or total<=0 or length(trim(nickname)) not between 2 and 24 then raise exception 'Invalid result';end if;
 points=p*100+g*70+good*40;
 insert into piano_star_scores(song_id,revision,difficulty,stage_key,player_id,player_name,score,accuracy,combo,updated_at) values(h,r,'vocal',d,player,trim(nickname),points,points::numeric/total,combo,now())
 on conflict(song_id,revision,difficulty,stage_key,player_id) do update set score=greatest(piano_star_scores.score,excluded.score),accuracy=greatest(piano_star_scores.accuracy,excluded.accuracy),combo=greatest(piano_star_scores.combo,excluded.combo),player_name=excluded.player_name,updated_at=now()
 where excluded.score>piano_star_scores.score or excluded.combo>piano_star_scores.combo;
end $$;
drop policy if exists piano_current_scores on public.piano_star_scores;
create policy piano_current_scores on public.piano_star_scores for select using(exists(select 1 from piano_songs s where s.id=song_id and s.revision=piano_star_scores.revision and s.visible and (stage_key='vocal' or exists(select 1 from jsonb_array_elements(s.metadata->'sections') part where stage_key='part-'||(part->>'startMs')||'-'||(part->>'endMs')))));
update piano_jobs j set state='queued',attempts=0,error=null,lease=null,expires_at=null,ready_at=now()
from piano_songs s where j.id=s.id and j.state='published' and j.rights='allowed' and s.metadata->>'mode' is distinct from 'full-vocal';
commit;
