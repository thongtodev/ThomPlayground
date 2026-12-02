begin;
create table if not exists public.piano_tile_scores(
 song_id text not null,revision uuid not null,difficulty text not null,player_id uuid not null,player_name text not null,
 score int not null,accuracy numeric not null,combo int not null,updated_at timestamptz not null default now(),
 primary key(song_id,revision,difficulty,player_id),foreign key(song_id,revision,difficulty) references public.piano_beatmaps
);
alter table public.piano_tile_scores enable row level security;
revoke all on public.piano_tile_scores from public,anon,authenticated;
grant select on public.piano_tile_scores to anon,authenticated;
drop policy if exists piano_current_scores on public.piano_tile_scores;
create policy piano_current_scores on public.piano_tile_scores for select using(exists(select 1 from piano_songs s where s.id=song_id and s.revision=piano_tile_scores.revision));
create or replace function public.piano_tile_score(h text,r uuid,d text,player uuid,nickname text,p int,g int,good int,miss int,combo int) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare total int; points int;
begin
 select jsonb_array_length(chart->'notes') into strict total from piano_beatmaps b join piano_songs s on s.id=b.song_id and s.revision=b.revision where s.visible and b.song_id=h and b.revision=r and b.difficulty=d;
 if p+g+good+miss is distinct from total or least(p,g,good,miss,combo)<0 or combo is null or combo>total-miss or (miss=0 and combo<>total) or length(trim(nickname)) not between 2 and 24 then raise exception 'Invalid result';end if;
 points=p*100+g*70+good*40;
 insert into piano_tile_scores values(h,r,d,player,trim(nickname),points,points::numeric/total,combo,now())
 on conflict(song_id,revision,difficulty,player_id) do update set score=greatest(piano_tile_scores.score,excluded.score),accuracy=greatest(piano_tile_scores.accuracy,excluded.accuracy),combo=greatest(piano_tile_scores.combo,excluded.combo),player_name=excluded.player_name,updated_at=now()
 where excluded.score>piano_tile_scores.score or excluded.combo>piano_tile_scores.combo;
end $$;
create or replace function public.piano_tile_ranking(p_player text) returns table(id text,player_name text,score numeric,secondary numeric,"position" bigint)
language sql stable security invoker set search_path=public,pg_temp as $$
 with totals as (select player_id,(array_agg(s.player_name order by updated_at desc))[1] nickname,sum(s.score)::numeric points,max(combo)::numeric streak from piano_tile_scores s group by player_id),
 ranked as (select *,row_number() over(order by points desc,streak desc,player_id) pos from totals)
 select player_id::text,nickname,points,streak,pos from ranked where pos<=9 or player_id::text=p_player order by pos
$$;
revoke all on function public.piano_tile_score(text,uuid,text,uuid,text,int,int,int,int,int),public.piano_tile_ranking(text) from public;
grant execute on function public.piano_tile_score(text,uuid,text,uuid,text,int,int,int,int,int),public.piano_tile_ranking(text) to anon,authenticated;
commit;
