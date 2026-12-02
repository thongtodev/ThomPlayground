-- JGKiD Piano Tiles · vocal beatmap generator v2 and Admin beatmap editing.
-- Run after 1.70.24 → 1.70.25 → 1.70.26 → 1.70.27. Re-runnable.
--  * one master beatmap per song (difficulty 'vocal', schemaVersion 3)
--  * Admin edits create a new revision (scores of the old map stay separate)
--  * re-generating a manually edited song creates a draft; the edited map
--    keeps serving until an Admin publishes the draft
--  * optimistic concurrency on metadata (updated_at) and on beatmaps (revision)
begin;

alter table public.piano_songs add column if not exists manual boolean not null default false;
alter table public.piano_songs add column if not exists draft_revision uuid;
alter table public.piano_songs add column if not exists draft_quality jsonb;
alter table public.piano_songs add column if not exists review jsonb not null default '[]';
alter table public.piano_songs add column if not exists updated_at timestamptz not null default now();

-- Admin may read every beatmap revision (drafts and history); players only the served one.
drop policy if exists piano_admin_charts on public.piano_beatmaps;
create policy piano_admin_charts on public.piano_beatmaps for select to authenticated using (public.is_game_admin());

-- Structural check of a schema-3 master beatmap (the worker and the editor run the full validator).
create or replace function public.piano_chart_ok(h text, chart jsonb, duration int) returns boolean
language plpgsql immutable set search_path=public,pg_temp as $$
declare n jsonb; prev_at int := -1000000; prev_end int := -1000000; lane_end int[] := array[-1000000,-1000000,-1000000,-1000000];
  a int; d int; l int;
begin
  if chart->>'schemaVersion' is distinct from '3' or chart->>'audioHash' is distinct from h or chart->>'difficulty' is distinct from 'vocal'
     or (chart->>'durationMs')::int is distinct from duration or jsonb_typeof(chart->'notes') is distinct from 'array'
     or jsonb_array_length(chart->'notes') = 0 or jsonb_array_length(chart->'notes') > 5000
     or coalesce((chart->>'approachMs')::int, 0) not between 1200 and 3200
     or coalesce((chart->>'hitWindowMs')::int, 0) not between 80 and 250 then
    return false;
  end if;
  for n in select value from jsonb_array_elements(chart->'notes') loop
    if jsonb_typeof(n->'lane') is distinct from 'number' or jsonb_typeof(n->'atMs') is distinct from 'number' or jsonb_typeof(n->'durationMs') is distinct from 'number'
       or n->>'lane' !~ '^[0-3]$' or n->>'atMs' !~ '^[0-9]+$' or n->>'durationMs' !~ '^[0-9]+$' then
      return false;
    end if;
    a := (n->>'atMs')::int; d := (n->>'durationMs')::int; l := (n->>'lane')::int;
    if a + d > duration or a - prev_at < 150 or a < prev_end or a - lane_end[l + 1] < 260
       or (n->>'type') is distinct from (case when d > 0 then 'hold' else 'tap' end) then
      return false;
    end if;
    prev_at := a; prev_end := a + d; lane_end[l + 1] := a + d;
  end loop;
  return true;
end $$;

-- Every song for Admin, including hidden ones and jobs that never published.
create or replace function public.piano_admin_songs() returns table(
  id text, revision uuid, metadata jsonb, visible boolean, manual boolean, draft_revision uuid,
  review jsonb, updated_at timestamptz, state text, error text, rights text)
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if public.is_game_admin() is not true then raise exception 'Admin required'; end if;
  return query
    select j.id, s.revision,
      coalesce(s.metadata, jsonb_build_object('title', j.filename, 'artist', '', 'album', '', 'sections', '[]'::jsonb)) || coalesce(j.overrides - 'sections', '{}'),
      coalesce(s.visible, false), coalesce(s.manual, false), s.draft_revision,
      coalesce(s.review, j.report->'reasons', '[]'), coalesce(s.updated_at, j.created_at), j.state, j.error, j.rights
    from piano_jobs j left join piano_songs s on s.id = j.id
    order by coalesce(s.metadata->>'title', j.filename);
end $$;

create or replace function public.piano_admin_meta(h text, base timestamptz, edits jsonb, show boolean default null) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare row_ piano_songs%rowtype;
begin
  if public.is_game_admin() is not true then raise exception 'Admin required'; end if;
  select * into row_ from piano_songs where id = h for update;
  if not found then raise exception 'Bài chưa có beatmap'; end if;
  if base is distinct from row_.updated_at then raise exception 'Bài vừa được sửa ở phiên khác. Tải lại để xem bản mới.'; end if;
  if jsonb_typeof(edits) is distinct from 'object' or (edits - array['title','artist','album']) <> '{}'::jsonb or length(edits::text) > 3000
     or exists(select 1 from jsonb_each(edits) e where jsonb_typeof(e.value) is distinct from 'string')
     or length(trim(coalesce(edits->>'title', 'x'))) = 0 or length(trim(coalesce(edits->>'artist', 'x'))) = 0 then
    raise exception 'Thông tin bài không hợp lệ';
  end if;
  if show is true and (jsonb_array_length(row_.review) > 0 or not exists(select 1 from piano_jobs where id = h and rights = 'allowed')) then
    raise exception 'Bài cần rà soát hoặc chưa được phép sử dụng nên chưa thể hiện';
  end if;
  update piano_jobs set overrides = overrides || edits where id = h;
  update piano_songs set metadata = metadata || edits, visible = coalesce(show, visible), updated_at = now() where id = h;
end $$;

-- Sections: same checks as 1.70.27, and the change is stamped for concurrency.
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
 update piano_songs set metadata=metadata||jsonb_build_object('sections',parts),updated_at=now() where id=h;
end $$;

-- Admin saves an edited beatmap (based on the served map or on the draft).
create or replace function public.piano_save_chart(h text, base uuid, chart jsonb) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare row_ piano_songs%rowtype; duration int; r uuid := gen_random_uuid(); from_draft boolean;
begin
  if public.is_game_admin() is not true then raise exception 'Admin required'; end if;
  select * into row_ from piano_songs where id = h for update;
  if not found then raise exception 'Bài chưa có beatmap'; end if;
  if base is distinct from row_.revision and base is distinct from row_.draft_revision then
    raise exception 'Beatmap vừa được thay đổi ở phiên khác. Tải lại để xem bản mới.';
  end if;
  from_draft := base is not distinct from row_.draft_revision and base is distinct from row_.revision;
  select (b.chart->>'durationMs')::int into duration from piano_beatmaps b where b.song_id = h and b.revision = base and b.difficulty = 'vocal';
  if not public.piano_chart_ok(h, chart, duration) then raise exception 'Beatmap chưa đạt kiểm tra'; end if;
  insert into piano_beatmaps(song_id, revision, difficulty, chart)
    values (h, r, 'vocal', chart || jsonb_build_object('source', 'admin', 'review', jsonb_build_object('needed', false, 'reasons', '[]'::jsonb)));
  update piano_songs set revision = r, manual = true, review = '[]', updated_at = now(), published_at = now(),
    draft_revision = case when from_draft then null else draft_revision end,
    draft_quality = case when from_draft then null else draft_quality end,
    metadata = metadata || jsonb_build_object('revisionHash', chart->>'revision', 'generatorVersion', chart->>'generatorVersion')
  where id = h;
  return r;
end $$;

create or replace function public.piano_publish_draft(h text, d uuid) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare row_ piano_songs%rowtype; c jsonb;
begin
  if public.is_game_admin() is not true then raise exception 'Admin required'; end if;
  select * into row_ from piano_songs where id = h for update;
  if not found or row_.draft_revision is distinct from d or d is null then raise exception 'Bản nháp đã thay đổi. Tải lại để xem bản mới.'; end if;
  if row_.draft_quality->>'passed' is distinct from 'true' then raise exception 'Bản nháp chưa đạt kiểm tra'; end if;
  select chart into c from piano_beatmaps where song_id = h and revision = d and difficulty = 'vocal';
  update piano_songs set revision = d, manual = (c->>'source' = 'admin'), draft_revision = null, draft_quality = null,
    review = '[]', updated_at = now(), published_at = now(),
    metadata = metadata || jsonb_build_object('generatorVersion', c->>'generatorVersion')
  where id = h;
end $$;

create or replace function public.piano_discard_draft(h text, d uuid) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if public.is_game_admin() is not true then raise exception 'Admin required'; end if;
  update piano_songs set draft_revision = null, draft_quality = null, updated_at = now() where id = h and draft_revision is not distinct from d;
  if not found then raise exception 'Bản nháp đã thay đổi. Tải lại để xem bản mới.'; end if;
end $$;

-- Worker publication (generator vocal-2.x). A manually edited song gets a draft.
create or replace function public.piano_publish(h text,t uuid,meta jsonb,charts jsonb,quality jsonb) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare c jsonb := charts->0; row_ piano_songs%rowtype;
begin
  perform 1 from piano_jobs where id=h and lease=t and state='validating' and expires_at>now() for update;
  if not found then raise exception 'Lease expired';end if;
  if (quality->>'passed') is distinct from 'true' or meta->>'mode' is distinct from 'full-vocal' or jsonb_typeof(charts) is distinct from 'array'
     or jsonb_array_length(charts) is distinct from 1 or c->>'generatorVersion' not like 'vocal-2.%'
     or not public.piano_chart_ok(h, c, (c->>'durationMs')::int) or (meta->>'durationMs')::int is distinct from (c->>'durationMs')::int then
    raise exception 'Invalid report';
  end if;
  select * into row_ from piano_songs where id=h for update;
  if not found then
    -- The song row must exist before its beatmap (foreign key); it serves this map.
    insert into piano_songs(id,revision,metadata,visible) select h,t,meta||overrides,rights='allowed' from piano_jobs where id=h;
    insert into piano_beatmaps(song_id,revision,difficulty,chart) values(h,t,'vocal',c);
  elsif row_.manual then
    insert into piano_beatmaps(song_id,revision,difficulty,chart) values(h,t,'vocal',c);
    update piano_songs set draft_revision=t, draft_quality=quality, updated_at=now() where id=h;
  else
    insert into piano_beatmaps(song_id,revision,difficulty,chart) values(h,t,'vocal',c);
    update piano_songs set metadata=(meta||(select overrides from piano_jobs where id=h))||jsonb_build_object('sections',coalesce(row_.metadata->'sections','[]')),
      revision=t, review='[]', draft_revision=null, draft_quality=null, published_at=now(), updated_at=now(),
      visible=row_.visible and exists(select 1 from piano_jobs where id=h and rights='allowed')
    where id=h;
  end if;
  update piano_jobs set state='published',lease=null,report=quality,error=null where id=h;
end $$;

-- Worker: the map failed automatic checks (e.g. vocal signal too weak). Keep it for Admin review.
create or replace function public.piano_reject_chart(h text,t uuid,meta jsonb,charts jsonb,quality jsonb) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare c jsonb := charts->0;
begin
  perform 1 from piano_jobs where id=h and lease=t and expires_at>now() for update;
  if not found then raise exception 'Lease expired';end if;
  if c->>'audioHash' is distinct from h or c->>'schemaVersion' is distinct from '3' or jsonb_typeof(c->'notes') is distinct from 'array' then
    raise exception 'Invalid report';
  end if;
  if exists(select 1 from piano_songs where id=h) then
    insert into piano_beatmaps(song_id,revision,difficulty,chart) values(h,t,'vocal',c);
    update piano_songs set draft_revision=t, draft_quality=quality, updated_at=now() where id=h;
  else
    -- Hidden until an Admin fixes and approves it.
    insert into piano_songs(id,revision,metadata,visible,review,draft_revision,draft_quality)
      select h,t,meta||overrides,false,coalesce(quality->'reasons','[]'),null,null from piano_jobs where id=h;
    insert into piano_beatmaps(song_id,revision,difficulty,chart) values(h,t,'vocal',c);
  end if;
  update piano_jobs set state='failed',lease=null,report=quality,error=left(coalesce(quality->'reasons',quality->'errors')::text,600) where id=h;
end $$;

-- A song still under review cannot be shown with the old 'show' action.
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
 when 'hide' then update piano_songs set visible=false,updated_at=now() where id=h;
 when 'show' then update piano_songs set visible=true,updated_at=now() where id=h and jsonb_array_length(review)=0 and exists(select 1 from piano_jobs where id=h and rights='allowed');
 else raise exception 'Unknown action';end case;
end $$;

revoke all on function public.piano_chart_ok(text,jsonb,int) from public,anon,authenticated;
revoke all on function public.piano_admin_songs(),public.piano_admin_meta(text,timestamptz,jsonb,boolean),public.piano_save_chart(text,uuid,jsonb),
  public.piano_publish_draft(text,uuid),public.piano_discard_draft(text,uuid),public.piano_save_sections(text,uuid,jsonb,jsonb),public.piano_manage(text,text,text) from public,anon;
grant execute on function public.piano_admin_songs(),public.piano_admin_meta(text,timestamptz,jsonb,boolean),public.piano_save_chart(text,uuid,jsonb),
  public.piano_publish_draft(text,uuid),public.piano_discard_draft(text,uuid),public.piano_save_sections(text,uuid,jsonb,jsonb),public.piano_manage(text,text,text) to authenticated;
revoke all on function public.piano_publish(text,uuid,jsonb,jsonb,jsonb),public.piano_reject_chart(text,uuid,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.piano_publish(text,uuid,jsonb,jsonb,jsonb),public.piano_reject_chart(text,uuid,jsonb,jsonb,jsonb) to service_role;

update public.piano_config set generator_version='vocal-2.0.0';
-- Regenerate every stored recording with the new generator. Songs keep their
-- metadata and sections; edited maps (none before this version) would get drafts.
update public.piano_jobs set state='queued',attempts=0,error=null,lease=null,expires_at=null,ready_at=now()
where state in ('published','failed') and rights='allowed';
commit;
