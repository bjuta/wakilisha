-- Read-only Registry discovery for a trusted Recording subject. No new write
-- capabilities, source receipts or publication authority are created here.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

create function mizizi_private.recording_knowledge_normalize_v1(v text)
returns text language sql immutable set search_path=pg_catalog as $$
 select lower(btrim(regexp_replace(translate(coalesce(v,''),'’‘',chr(39)||chr(39)),'[[:space:]]+',' ','g')))
$$;

-- The full-edition EXPLAIN on the existing catalogue used a nested loop
-- over the title scan (2453 estimated Tracks × 100 subjects). Exact and
-- feature-stripped lookups must be indexable independently. Use built-ins
-- rather than the private function in the expression indexes so ordinary
-- authorized Registry writers do not need execute access to the resolver.
create index registry_tracks_mizizi_title_v1_idx on public.registry_tracks
 (lower(btrim(regexp_replace(translate(coalesce(title,''),'’‘',chr(39)||chr(39)),'[[:space:]]+',' ','g'))));
create index registry_tracks_mizizi_title_base_v1_idx on public.registry_tracks
 (regexp_replace(lower(btrim(regexp_replace(translate(coalesce(title,''),'’‘',chr(39)||chr(39)),'[[:space:]]+',' ','g'))),'[[:space:]]*\(?(feat\.?|ft\.?) .*$',''));
create index registry_tracks_mizizi_isrc_v1_idx on public.registry_tracks (upper(btrim(isrc))) where isrc is not null;
create index registry_track_provider_links_mizizi_isrc_v1_idx on public.registry_track_provider_links (upper(btrim(isrc))) where isrc is not null;
create index registry_artists_mizizi_name_v1_idx on public.registry_artists
 (lower(btrim(regexp_replace(translate(coalesce(display_name,''),'’‘',chr(39)||chr(39)),'[[:space:]]+',' ','g')))) where status='active';
create index registry_artist_aliases_mizizi_name_v1_idx on public.registry_artist_aliases
 (lower(btrim(regexp_replace(translate(coalesce(alias_display_name,''),'’‘',chr(39)||chr(39)),'[[:space:]]+',' ','g')))) where status='active';

-- Revalidate a retained duration without issuing a grant, acquiring a row
-- lock or admitting evidence. The ISRC dependency must itself be current.
create function mizizi_private.recording_knowledge_duration_current_v1(s jsonb,a jsonb)
returns boolean language sql stable set search_path=pg_catalog as $$
 with receipts as materialized (select * from mizizi_private.recording_research_receipts_v1(s)),
 dependency as (
  select e.claim_payload->'assessment' assessed from platform_private.registry_evidence_assertions e
  where e.id::text=a->>'isrc_decision_id'
    and mizizi_private.recording_isrc_decision_current_v1(s,e.id)
 ), evidence as (
  select x->>'origin' origin,(e.claim_payload#>>'{observation,durationMs}')::bigint ms
  from jsonb_array_elements(coalesce(a->'evidence','[]'::jsonb)) x join receipts e
    on e.id::text=x->>'id' and e.assertion_fingerprint=x->>'fingerprint'
  where e.claim_payload->>'standing'='candidate'
    and upper(btrim(e.claim_payload#>>'{observation,isrc}'))=a->>'isrc'
    and e.claim_payload#>>'{observation,durationMs}' ~ '^[1-9][0-9]{0,8}$'
 ), spread as (
  select count(distinct origin) origins,min(ms) lo,max(ms) hi from evidence
 )
 select exists(select 1 from dependency cross join spread
  where a->>'contract'='mizizi.recording_duration_assessment.v1'
   and a->>'ruleset'='recording-duration-chart-anchored-v1'
   and a->>'recording_id'=s->>'recordingId' and a->>'workspace_id'=s->>'workspaceId'
   and a->>'determination_id'=s->>'determinationEventId' and a->>'determination_revision'=s->>'determinationRevision'
   and a->>'case_id'=s->>'caseId' and a->>'case_revision'=s->>'caseRevision'
   and a->>'research_policy_sha'=s->>'policySha' and assessed->>'isrc'=a->>'isrc'
   and a->'evidence'=assessed->'evidence'
   and origins>=2 and hi-lo<=2000 and a->'range_ms'=jsonb_build_array(lo,hi)
   and case when a->>'duration_ms' ~ '^[1-9][0-9]{0,8}$'
      then (a->>'duration_ms')::bigint between hi-2000 and lo+2000 else false end
   and not exists(select 1 from receipts e where e.claim_payload->>'standing'='conflict' or
     (e.claim_payload->>'standing'='candidate' and upper(btrim(e.claim_payload#>>'{observation,isrc}'))=a->>'isrc'
      and case when e.claim_payload#>>'{observation,durationMs}' ~ '^[1-9][0-9]{0,8}$'
        then (e.claim_payload#>>'{observation,durationMs}')::bigint not between hi-2000 and lo+2000 else false end))
   and not exists(select 1 from platform_private.charts2_recording_determination_events_v1 d
      join public.registry_tracks t on t.id=d.canonical_track_id and t.status='active'
      where d.id::text=s->>'determinationEventId' and t.duration_ms is not null and
       (t.duration_ms<=0 or t.duration_ms not between hi-2000 and lo+2000))
   and not exists(select 1 from jsonb_array_elements(s->'assertions') x where x->>'field'='duration_ms'
     and case when x->>'value' ~ '^[1-9][0-9]{0,8}$' then (x->>'value')::bigint not between hi-2000 and lo+2000 else true end))
$$;

-- Historical decisions are audit leads until verified against the exact current
-- subject. Keep immutable history and report why a prior decision cannot travel.
create function mizizi_private.recording_knowledge_decisions_v1(s jsonb)
returns jsonb language sql stable set search_path=pg_catalog as $$
 with receipts as (
  select e.id,e.assertion_fingerprint from mizizi_private.recording_research_receipts_v1(s) e
 ), decisions as (
  select e.id,e.created_at,e.claim_payload->'assessment' a,e.claim_key,
   case when e.claim_key='registry.recording.isrc.admission'
      then mizizi_private.recording_isrc_decision_current_v1(s,e.id)
      when e.claim_key='registry.recording.duration.admission' then mizizi_private.recording_knowledge_duration_current_v1(s,e.claim_payload->'assessment')
      else false end as is_current
  from platform_private.registry_evidence_assertions e
  join platform_private.registry_mutation_operations o on o.id::text=e.claim_payload->>'operation_id'
    and o.status='succeeded' and o.verifier_status='passed' and o.result_payload->>'decision_id'=e.id::text
    and o.result_payload->>'decision_fingerprint'=e.assertion_fingerprint
  where e.subject_type='recording' and e.subject_id::text=s->>'recordingId'
    and e.claim_key in ('registry.recording.isrc.admission','registry.recording.duration.admission','registry.recording.enrichment.admission')
    and e.trust_class='INTERNAL_FACT' and e.recorded_by_principal_key='system:mizizi'
    and e.claim_payload#>>'{assessment,workspace_id}'=s->>'workspaceId'
 ), evaluated as (
  select *,case when a->>'determination_id' is distinct from s->>'determinationEventId'
      or a->>'determination_revision' is distinct from s->>'determinationRevision' then 'determination_changed'
    when a->>'case_id' is distinct from s->>'caseId' or a->>'case_revision' is distinct from s->>'caseRevision' then 'case_changed'
    when a->>'research_policy_sha' is distinct from s->>'policySha' then 'policy_changed'
    when is_current then 'current'
    when exists(select 1 from jsonb_array_elements(coalesce(a->'evidence','[]'::jsonb)) x
      where not exists(select 1 from receipts r where r.id::text=x->>'id' and r.assertion_fingerprint=x->>'fingerprint'))
      then 'evidence_changed_or_revoked'
    when claim_key<>'registry.recording.isrc.admission' then 'dependent_reassessment_required'
    else 'currentness_check_failed' end reason
  from decisions
 )
 select coalesce(jsonb_agg(jsonb_build_object('decisionId',id,'claim',claim_key,
  'isrc',a->>'isrc','durationMs',a->'duration_ms','eventId',a->>'determination_id',
  'observedAt',created_at,'evidence',a->'evidence','current',is_current,'reason',reason)
  order by created_at desc,id),'[]'::jsonb) from evaluated
$$;

-- Internal, never granted to the worker. Input is built by the existing
-- lease-bound reader or a completed exact active grant subject.
create function mizizi_private.recording_knowledge_candidates_v1(s jsonb, decisions jsonb)
returns jsonb language sql stable set search_path=pg_catalog as $$
 with target as (
   select d.canonical_track_id,d.appearances,
    mizizi_private.recording_knowledge_normalize_v1(s->>'title') title,
    mizizi_private.recording_knowledge_normalize_v1(s->>'artist') artist
   from platform_private.charts2_recording_determination_events_v1 d
   where d.id::text=s->>'determinationEventId' and d.recording_id::text=s->>'recordingId'
     and d.revision::text=s->>'determinationRevision' and d.state='confirmed'
 ), observations as materialized (
   select e.id,e.claim_payload->'observation' obs,e.claim_payload->>'standing' standing,
    e.claim_payload->>'provider' provider,e.claim_payload->>'provider_object_id' object_id
   from mizizi_private.recording_research_receipts_v1(s) e
 ), codes as (
   select upper(btrim(x->>'isrc')) code,coalesce((x->>'current')::boolean,false) verified
   from jsonb_array_elements(decisions) x where x->>'claim'='registry.recording.isrc.admission'
   union all select upper(btrim(obs->>'isrc')),false from observations
   union all select upper(btrim(x->>'value')),false from jsonb_array_elements(s->'assertions') x where x->>'field'='isrc'
 ), valid_codes as (
   select code,bool_or(verified) verified from codes where code ~ '^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$' group by code
 ), provider_objects as (
   select x->>'provider_key' provider,x->>'provider_track_id' object_id,true anchor from target cross join lateral jsonb_array_elements(appearances) x
   union all select provider,object_id,false from observations where provider in ('apple_music','spotify','musicbrainz')
 ), provider_hits as (
   select l.track_id,bool_or(p.anchor and l.match_status='matched' and (l.storefront is null or upper(l.storefront)='KE')) anchor
   from public.registry_track_provider_links l join provider_objects p
     on p.provider=l.provider_key and p.object_id=l.provider_track_id
   group by l.track_id
 ), title_hits as (
   select t.id from public.registry_tracks t cross join target z
   where t.normalized_title=z.title
   union select t.id from public.registry_tracks t cross join target z
   where lower(btrim(regexp_replace(translate(coalesce(t.title,''),'’‘',chr(39)||chr(39)),'[[:space:]]+',' ','g')))=z.title
   union select t.id from public.registry_tracks t cross join target z
   where regexp_replace(lower(btrim(regexp_replace(translate(coalesce(t.title,''),'’‘',chr(39)||chr(39)),'[[:space:]]+',' ','g'))),'[[:space:]]*\(?(feat\.?|ft\.?) .*$','') =
         regexp_replace(z.title,'[[:space:]]*\(?(feat\.?|ft\.?) .*$','')
 ), candidate_ids as (
   select canonical_track_id id from target where canonical_track_id is not null
   union select t.id from public.registry_tracks t join valid_codes c on c.code=upper(btrim(t.isrc)) where t.isrc is not null
   union select l.track_id from public.registry_track_provider_links l join valid_codes c on c.code=upper(btrim(l.isrc)) where l.isrc is not null
   union select track_id from provider_hits
   union select id from title_hits
 ), names as (
   -- Resolve registered full names first (including names containing "&").
   select z.artist part from target z where exists(
    select 1 from public.registry_artists a where a.status='active' and lower(btrim(regexp_replace(translate(coalesce(a.display_name,''),'’‘',chr(39)||chr(39)),'[[:space:]]+',' ','g')))=z.artist
    union all select 1 from public.registry_artist_aliases al join public.registry_artists a on a.id=al.canonical_artist_id and a.status='active'
       where al.status='active' and lower(btrim(regexp_replace(translate(coalesce(al.alias_display_name,''),'’‘',chr(39)||chr(39)),'[[:space:]]+',' ','g')))=z.artist)
   union all select btrim(x) from target z cross join lateral regexp_split_to_table(z.artist,'[[:space:]]+(&|and|feat\.?|ft\.?|featuring|x)[[:space:]]+|,[[:space:]]*') x
    where not exists(select 1 from public.registry_artists a where a.status='active' and lower(btrim(regexp_replace(translate(coalesce(a.display_name,''),'’‘',chr(39)||chr(39)),'[[:space:]]+',' ','g')))=z.artist)
      and not exists(select 1 from public.registry_artist_aliases al join public.registry_artists a on a.id=al.canonical_artist_id and a.status='active'
       where al.status='active' and lower(btrim(regexp_replace(translate(coalesce(al.alias_display_name,''),'’‘',chr(39)||chr(39)),'[[:space:]]+',' ','g')))=z.artist)
 ), artist_matches as (
   select n.part,a.id artist_id,null::uuid alias_id from names n join public.registry_artists a on a.status='active' and
     n.part in (lower(btrim(regexp_replace(translate(coalesce(a.display_name,''),'’‘',chr(39)||chr(39)),'[[:space:]]+',' ','g'))),lower(btrim(regexp_replace(translate(coalesce(a.normalized_name,''),'’‘',chr(39)||chr(39)),'[[:space:]]+',' ','g'))))
   union select n.part,a.id,al.id from names n join public.registry_artist_aliases al on al.status='active'
    and n.part=lower(btrim(regexp_replace(translate(coalesce(al.alias_display_name,''),'’‘',chr(39)||chr(39)),'[[:space:]]+',' ','g')))
    join public.registry_artists a on a.id=al.canonical_artist_id and a.status='active'
 ), artist_resolution as (
   select n.part,count(distinct m.artist_id) matches,
     coalesce(jsonb_agg(distinct m.artist_id) filter(where m.artist_id is not null),'[]'::jsonb) artist_ids,
     coalesce(jsonb_agg(distinct m.alias_id) filter(where m.alias_id is not null),'[]'::jsonb) alias_ids
   from (select distinct part from names where part<>'') n left join artist_matches m on m.part=n.part group by n.part
 ), tracks as (
   select t.*,z.canonical_track_id=t.id bound,
     coalesce(h.anchor,false) provider_anchor,
     exists(select 1 from valid_codes c where c.code=upper(btrim(t.isrc)) and c.verified) verified_isrc,
     exists(select 1 from valid_codes c where c.code=upper(btrim(t.isrc))) candidate_isrc,
     h.track_id is not null provider_hit,
     exists(select 1 from title_hits h2 where h2.id=t.id) title_hit,
     lower(btrim(regexp_replace(translate(coalesce(t.title,''),'’‘',chr(39)||chr(39)),'[[:space:]]+',' ','g')))=z.title title_exact,
     exists(select 1 from public.registry_track_artists cr join artist_matches m on m.artist_id=cr.artist_id
       join artist_resolution ar on ar.part=m.part and ar.matches=1
       where cr.track_id=t.id and cr.status='active') artist_match,
     not exists(select 1 from artist_resolution ar where ar.matches<>1 or not exists(
       select 1 from public.registry_track_artists cr join artist_matches m on m.artist_id=cr.artist_id and m.part=ar.part
       where cr.track_id=t.id and cr.status='active')) and exists(select 1 from artist_resolution) all_artists,
     exists(select 1 from valid_codes c where c.verified and c.code is distinct from upper(btrim(t.isrc))) verified_conflict,
     exists(select 1 from observations o where o.standing in ('candidate','conflict') and
       mizizi_private.recording_knowledge_normalize_v1(o.obs->>'title')=z.title and
       mizizi_private.recording_knowledge_normalize_v1(o.obs->>'artist')=z.artist and
       o.obs->>'isrc' is not null and upper(btrim(o.obs->>'isrc')) is distinct from upper(btrim(t.isrc))) observation_conflict
   from candidate_ids ids join public.registry_tracks t on t.id=ids.id cross join target z
   left join provider_hits h on h.track_id=t.id
 ), candidates as (
   select t.id, jsonb_build_object('trackId',id,'status',status,'title',title,'isrc',isrc,'durationMs',duration_ms,
    'bound',coalesce(bound,false),'providerAnchor',provider_anchor,'verifiedIsrc',verified_isrc,'candidateIsrc',candidate_isrc,
    'providerHit',provider_hit,'titleMatch',title_hit,'exactTitle',title_exact,'artistMatch',artist_match,'allArtists',all_artists,
    'identifierConflict',verified_conflict or observation_conflict,
    'updatedAt',updated_at,'stateFingerprint',platform_private.registry_subject_state_fingerprint('track',id),
    'artworkImageId',artwork_image_id,'artworkRef',artwork_url,'previewRef',preview_url,
    'credits',coalesce((select jsonb_agg(jsonb_build_object('id',cr.id,'artistId',cr.artist_id,'name',coalesce(cr.display_credit,cr.artist_name_text),
       'role',cr.role,'status',cr.status,'primary',cr.is_primary,'featured',cr.is_featured,'order',cr.credit_order,'source',cr.source,'updatedAt',cr.updated_at) order by cr.credit_order,cr.id)
       from public.registry_track_artists cr where cr.track_id=t.id),'[]'::jsonb),
    'releases',coalesce((select jsonb_agg(jsonb_build_object('membershipId',m.id,'releaseId',r.id,'status',m.status,'releaseStatus',r.status,
       'title',r.title,'date',r.release_date,'datePrecision',r.release_date_precision,'type',r.release_type,'upc',r.upc,
       'labelId',r.label_id,'artworkImageId',r.artwork_image_id,'disc',m.disc_number,'position',m.track_number,'source',m.source,'updatedAt',greatest(m.updated_at,r.updated_at))
       order by m.id) from public.registry_release_tracks m join public.registry_releases r on r.id=m.release_id where m.track_id=t.id),'[]'::jsonb),
    'providerLinks',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'provider',l.provider_key,'objectId',l.provider_track_id,'releaseObjectId',l.provider_release_id,
        'artistObjectIds',l.provider_artist_ids,'territory',l.storefront,'status',l.match_status,'isrc',l.isrc,'durationMs',l.duration_ms,
        'artworkRef',l.artwork_url,'previewRef',l.preview_url,'checkedAt',l.last_checked_at,'updatedAt',l.updated_at) order by l.id)
        from public.registry_track_provider_links l where l.track_id=t.id),'[]'::jsonb)
   ) value
   from tracks t
 ), result as (
   select coalesce(jsonb_agg(value order by id),'[]'::jsonb) candidates from candidates
 )
 select jsonb_build_object('boundTrackId',(select canonical_track_id from target),'candidates',result.candidates,
  'artists',coalesce((select jsonb_agg(jsonb_build_object('name',part,'matches',matches,'artistIds',artist_ids,'aliasIds',alias_ids) order by part)
   from artist_resolution),'[]'::jsonb),
  'observations',coalesce((select jsonb_agg(jsonb_build_object('evidenceId',id,'fields',obs,'standing',standing,'provider',provider) order by id)
   from observations),'[]'::jsonb))
 from result where exists(select 1 from target)
$$;

-- The candidate set is an assessment, never an instruction to mutate Charts.
-- A conflicting hard identifier prevents reuse even if a binding exists.
create function mizizi_private.recording_knowledge_resolve_v1(s jsonb, candidates jsonb, decisions jsonb)
returns jsonb language sql stable set search_path=pg_catalog as $$
 with rows as (
  select x, x->>'trackId' id, x->>'status'='active' active,
   coalesce((x->>'bound')::boolean,false) bound,
   (x->>'providerAnchor')::boolean or (x->>'verifiedIsrc')::boolean strong,
   (x->>'providerHit')::boolean or (x->>'candidateIsrc')::boolean or (x->>'artistMatch')::boolean relevant,
   (x->>'identifierConflict')::boolean conflict
  from jsonb_array_elements(candidates->'candidates') x
 ), stats as (
  select count(*) filter(where active and (bound or strong)) hard_count,
   count(*) filter(where active and relevant) relevant_count,
   count(*) filter(where not active and (bound or strong or relevant)) inactive_count,
   count(*) filter(where active and (bound or strong) and
      not conflict and (bound or ((x->>'exactTitle')::boolean and (x->>'allArtists')::boolean))) confirmed_count,
   bool_or(conflict and (bound or strong)) hard_conflict
  from rows
 ), choice as (
  select case
    when hard_conflict or hard_count>1 or (hard_count>0 and exists(select 1 from rows where not active and (bound or strong))) then 'identity_conflict'
    when candidates->>'boundTrackId' is not null and not exists(select 1 from rows where bound and active) then 'identity_conflict'
    when hard_count=1 and confirmed_count=1 then 'confirmed'
    when relevant_count>1 then 'competing_identities'
    when relevant_count=1 or hard_count=1 then 'probable'
    when inactive_count>0 then 'review_inactive'
    else 'unresolved' end status from stats
 ), selected as (
  select x from rows cross join choice where choice.status='confirmed' and active and (bound or strong)
 ), track as (select coalesce((select x from selected),'{}'::jsonb) t),
 facts as (
  select dim,field,value,ref,verified
  from track cross join lateral (values
    ('identity','title',t->'title',t->>'trackId',true),
    ('isrc','isrc',case when t->>'isrc' ~ '^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$' then t->'isrc' end,t->>'trackId',true),
    ('duration','durationMs',case when t->>'durationMs' ~ '^[1-9][0-9]{0,8}$' then t->'durationMs' end,t->>'trackId',true),
    ('registry','trackId',t->'trackId',t->>'trackId',true),
    ('artwork','artworkImageId',t->'artworkImageId',t->>'trackId',false),
    ('artwork','artworkRef',t->'artworkRef',t->>'trackId',false),
    ('preview','previewRef',t->'previewRef',t->>'trackId',false)
  ) f(dim,field,value,ref,verified)
  where value is not null and value<>'null'::jsonb and value<>'""'::jsonb
  union all
  select 'identity','artistResolution',x,t->>'trackId',true from track
    cross join lateral jsonb_array_elements(candidates->'artists') x where t ? 'trackId'
  union all
  select 'credits','credit',x,x->>'id',true from track cross join lateral jsonb_array_elements(coalesce(t->'credits','[]'::jsonb)) x
   where x->>'status'='active' and x->>'artistId' is not null
  union all
  select 'release','membership',x,x->>'membershipId',true from track cross join lateral jsonb_array_elements(coalesce(t->'releases','[]'::jsonb)) x
   where x->>'status'='active' and x->>'releaseStatus'='active'
  union all
  select 'destination','providerIdentity',x,x->>'id',false from track cross join lateral jsonb_array_elements(coalesce(t->'providerLinks','[]'::jsonb)) x
   where x->>'status'='matched' and (x->>'territory' is null or upper(x->>'territory')='KE')
  union all
  select k.dim,k.field,x->k.field,x->>'id',false from track cross join lateral jsonb_array_elements(coalesce(t->'providerLinks','[]'::jsonb)) x
    cross join lateral (values('artwork','artworkRef'),('preview','previewRef')) k(dim,field)
   where x->>'status'='matched' and (x->>'territory' is null or upper(x->>'territory')='KE')
    and nullif(x->>k.field,'') is not null
 ), conflicts as (
  select distinct f.dim from facts f cross join lateral jsonb_array_elements(candidates->'observations') o
   where f.field in ('isrc','durationMs') and nullif(o#>>array['fields',f.field],'') is not null
    and mizizi_private.recording_knowledge_normalize_v1(o#>>'{fields,title}')=mizizi_private.recording_knowledge_normalize_v1(s->>'title')
    and mizizi_private.recording_knowledge_normalize_v1(o#>>'{fields,artist}')=mizizi_private.recording_knowledge_normalize_v1(s->>'artist')
    and case when f.field='durationMs' then case when o#>>'{fields,durationMs}' ~ '^[1-9][0-9]{0,8}$' then abs((o#>>'{fields,durationMs}')::bigint-(f.value#>>'{}')::bigint)>2000 else true end
     else upper(btrim(o#>>'{fields,isrc}'))<>f.value#>>'{}' end
 ), dimensions as (
   select * from (values
    ('identity',array['title','artist']),('isrc',array['isrc']),('registry',array[]::text[]),
    ('release',array['releaseTitle','releaseDate','releaseType','releaseUpc','label','discNumber','trackNumber']),
    ('duration',array['durationMs']),('artwork',array['artworkRef','artworkAvailable']),
    ('credits',array['credit','composer','producer','lyricist','performer']),
    ('preview',array['previewRef','previewAvailable']),('destination',array['destinationAvailable'])
   ) d(dim,keys)
 ), report as (
  select d.dim,case
   when s->'grantDimensions' is not null and s->'grantDimensions'<>'null'::jsonb and not (s->'grantDimensions') ? d.dim then 'outside_scope'
   when choice.status in ('identity_conflict','competing_identities') and d.dim in ('registry','identity') then 'contested'
   when exists(select 1 from conflicts c where c.dim=d.dim) then 'contested'
   when choice.status='confirmed' and d.dim in ('identity','registry') then 'registry_satisfied'
   when d.dim in ('isrc','duration') and exists(select 1 from facts f where f.dim=d.dim and verified) then 'registry_satisfied'
   when exists(select 1 from facts f where f.dim=d.dim) then 'supported'
   when exists(select 1 from jsonb_array_elements(candidates->'observations') o where
      o->>'standing'='conflict' and (o->'fields') ?| case d.dim when 'isrc' then array['isrc'] when 'duration' then array['durationMs']
       when 'release' then array['releaseTitle','releaseDate'] when 'artwork' then array['artworkRef','artworkAvailable']
       when 'preview' then array['previewRef','previewAvailable'] when 'credits' then array['credit','composer','producer']
       when 'destination' then array['destinationAvailable'] when 'identity' then array['title','artist'] else array[]::text[] end) then 'contested'
   when d.dim='registry' and choice.status in ('probable','review_inactive') then 'supported'
   when d.dim in ('isrc','duration') and exists(select 1 from jsonb_array_elements(decisions) e
      where e->>'claim'='registry.recording.'||d.dim||'.admission' and e->>'current'='true') then 'established_retained'
   when d.dim in ('isrc','duration') and exists(select 1 from jsonb_array_elements(decisions) e
      where e->>'claim'='registry.recording.'||d.dim||'.admission') then 'stale'
   when exists(select 1 from jsonb_array_elements(candidates->'observations') o
      where o->>'standing'='candidate' and (o->'fields') ?| d.keys) then 'supported'
   else 'missing' end status
  from dimensions d cross join choice
 )
 select jsonb_build_object('contract','mizizi.recording_knowledge.v1',
  'recordingId',s->>'recordingId','determinationEventId',s->>'determinationEventId','determinationRevision',s->'determinationRevision',
  'policySha',s->>'policySha','lookupStatus',choice.status,'boundTrackId',candidates->'boundTrackId',
  'matchedTrackId',(select t->'trackId' from track),'artists',candidates->'artists',
  'candidates',candidates->'candidates','decisions',decisions,
  'dimensions',(select jsonb_agg(jsonb_build_object('dimension',r.dim,'status',r.status,
    'reason',case r.status when 'registry_satisfied' then 'established_registry_fact' when 'established_retained' then 'current_verified_decision' when 'supported' then 'partial_or_unverified_reference'
       when 'contested' then 'contradictory_evidence' when 'outside_scope' then 'outside_grant' when 'stale' then 'prior_decision_requires_reassessment' else 'additional_evidence_required' end,
    'evidenceIds',coalesce((select jsonb_agg(o->'evidenceId' order by o->>'evidenceId') from jsonb_array_elements(candidates->'observations') o
      join dimensions d on d.dim=r.dim and (o->'fields') ?| d.keys where r.status<>'outside_scope'),'[]'::jsonb),
    'facts',coalesce((select jsonb_agg(jsonb_build_object('field',f.field,'value',f.value,'registryRef',f.ref,'verified',f.verified)
        order by f.field,f.ref) from facts f where f.dim=r.dim and r.status<>'outside_scope'),'[]'::jsonb)) order by r.dim) from report r),
  'satisfiedDimensions',(select coalesce(jsonb_agg(dim order by dim),'[]'::jsonb) from report where status='registry_satisfied'),
  'observedAt',statement_timestamp(),'mutationAllowed',false,'playbackAllowed',false)
 from choice
$$;

create function mizizi_private.recording_knowledge_context_v1(s jsonb)
returns jsonb language plpgsql stable set search_path=pg_catalog as $$
declare decisions jsonb; candidates jsonb; result jsonb; gid uuid; collisions jsonb;
begin
 if s is null then return null; end if;
 decisions:=mizizi_private.recording_knowledge_decisions_v1(s);
 candidates:=mizizi_private.recording_knowledge_candidates_v1(s,decisions);
 if candidates is null then return null; end if;
 result:=mizizi_private.recording_knowledge_resolve_v1(s,candidates,decisions);
 select b.grant_id into gid from mizizi_private.recording_research_grant_jobs_v1 b
  where b.job_id::text=s->>'jobId';
 if gid is null and s->>'grantId' is not null then gid:=(s->>'grantId')::uuid; end if;
 select coalesce(jsonb_agg(distinct jsonb_build_object('trackId',t->>'trackId','otherRecordingId',d.recording_id)),'[]'::jsonb)
 into collisions
 from mizizi_private.recording_research_grants_v1 g
 cross join lateral jsonb_array_elements(g.targets) tg
 join platform_private.charts2_recording_determination_events_v1 d on d.id::text=tg->>'determinationEventId'
   and d.recording_id::text=tg->>'recordingId' and d.revision::text=tg->>'determinationRevision'
 cross join lateral jsonb_array_elements(candidates->'candidates') t
 where g.id=gid and d.recording_id::text<>s->>'recordingId'
   and (d.canonical_track_id::text=t->>'trackId' or
     exists(select 1 from jsonb_array_elements(d.assertions) a where a->>'field'='isrc'
       and upper(btrim(a->>'value'))=upper(btrim(t->>'isrc'))) or
     exists(select 1 from jsonb_array_elements(d.appearances) a
       join public.registry_track_provider_links l on l.provider_key=a->>'provider_key' and l.provider_track_id=a->>'provider_track_id'
       where l.track_id::text=t->>'trackId' and l.match_status='matched' and (l.storefront is null or upper(l.storefront)='KE')) or
     exists(select 1 from mizizi_private.recording_research_grant_jobs_v1 b
       join platform_private.jobs j on j.id=b.job_id
       join mizizi_private.cases c on c.id=j.resource_id and c.subject_id=d.recording_id
       join mizizi_private.case_receipt_links l on l.case_id=c.id and l.workspace_id=c.workspace_id and l.relation_type='evidence'
       join platform_private.registry_evidence_assertions e on e.id=l.authority_id and e.assertion_fingerprint=l.authority_fingerprint
       where b.grant_id=g.id and b.recording_id=d.recording_id and e.subject_type='recording' and e.subject_id=d.recording_id
        and e.claim_key='registry.recording.research' and e.claim_payload->>'determination_event_id'=d.id::text
        and e.claim_payload->>'determination_revision'=d.revision::text and e.claim_payload->>'policy_sha'=g.policy_sha
        and e.claim_payload->>'case_revision'=c.revision::text
        and e.claim_payload->>'standing'='candidate' and upper(btrim(e.claim_payload#>>'{observation,isrc}'))=upper(btrim(t->>'isrc'))
        and not exists(select 1 from platform_private.registry_evidence_assertions rev where rev.subject_type='recording'
           and rev.subject_id=d.recording_id and rev.claim_key='registry.recording.research_review'
           and rev.claim_payload->>'evidence_id'=e.id::text and rev.claim_payload->>'decision'='revoke_source')));
 return result||jsonb_build_object('cohortCollisions',collisions,
  'correctionRequired',result->>'lookupStatus'='identity_conflict' and result->>'boundTrackId' is not null,
  'linkReviewRequired',jsonb_array_length(collisions)>0,
  'linkAllowed',false);
end $$;

revoke all on function mizizi_private.recording_knowledge_normalize_v1(text),
 mizizi_private.recording_knowledge_duration_current_v1(jsonb,jsonb),
 mizizi_private.recording_knowledge_decisions_v1(jsonb),
 mizizi_private.recording_knowledge_candidates_v1(jsonb,jsonb),
 mizizi_private.recording_knowledge_resolve_v1(jsonb,jsonb,jsonb),
 mizizi_private.recording_knowledge_context_v1(jsonb)
 from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;

-- Only the existing bound reader and report may expose the new context.
create or replace function mizizi_private.read_recording_research_job_v1(p_job uuid,p_worker text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare s jsonb;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 s:=mizizi_private.recording_research_job_subject_v1(p_job,p_worker);
 return s||jsonb_build_object('registryKnowledge',mizizi_private.recording_knowledge_context_v1(s),
   'retained',(select coalesce(jsonb_agg(jsonb_build_object(
   'evidenceId',e.id,'provider',e.claim_payload->>'provider','sourceRef',e.source_ref,
   'fields',e.claim_payload->'observation','standing',e.claim_payload->>'standing')),'[]'::jsonb)
   from mizizi_private.recording_research_receipts_v1(s) e));
end $$;

-- Completed grant read, never a free catalogue search. A revoked grant or
-- superseded determination cannot expose a new private assessment.
create function mizizi_private.recording_knowledge_completed_subject_v1(p_job uuid)
returns jsonb language sql stable set search_path=pg_catalog as $$
 select jsonb_build_object('recordingId',d.recording_id,'caseId',c.id,'workspaceId',c.workspace_id,
  'caseRevision',c.revision,'determinationEventId',d.id,'determinationRevision',d.revision,
  'policySha',g.policy_sha,'grantId',g.id,'grantDimensions',to_jsonb(g.dimensions),'dimensions',to_jsonb(g.dimensions),
  'assertions',d.assertions,'trackId',d.canonical_track_id,
  'title',(select x->>'value' from jsonb_array_elements(d.assertions) x where x->>'field'='title' limit 1),
  'artist',(select x->>'value' from jsonb_array_elements(d.assertions) x where x->>'field'='artist_display' limit 1),
  'registry',(select jsonb_build_object('isrc',t.isrc) from public.registry_tracks t where t.id=d.canonical_track_id and t.status='active'))
 from mizizi_private.recording_research_grant_jobs_v1 b
 join mizizi_private.recording_research_grants_v1 g on g.id=b.grant_id
 join platform_private.jobs j on j.id=b.job_id and j.status='succeeded' and j.locked_by is null
 join mizizi_private.cases c on c.id=j.resource_id and c.subject_id=b.recording_id
 join mizizi_private.workspaces w on w.id=c.workspace_id and w.status='active' and w.workspace_key='wakilisha-internal'
 join platform_private.command_receipts cr on cr.id=j.command_receipt_id and cr.resource_id=c.id
   and cr.status='succeeded' and cr.command_type=j.command_type
 join platform_private.charts2_current_determinations_v1() d on d.recording_id=b.recording_id and d.state='confirmed'
 where b.job_id=p_job and c.subject_type='recording' and c.claim_family_key='recording_research'
 and c.case_state in ('open','in_progress') and c.current_stage='research'
 and c.revision::text=j.input_payload->>'expected_case_revision'
 and j.command_type='mizizi.case_research_v1' and j.job_type='mizizi.case_research_v1'
 and mizizi_private.recording_research_grant_job_v1(p_job,true)
 and mizizi_private.recording_research_grant_reason_v1(j.input_payload->>'reason',d.recording_id,d.id,d.revision)
$$;
revoke all on function mizizi_private.recording_knowledge_completed_subject_v1(uuid)
 from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;

-- Preserve the established result contract and append the authoritative
-- read-only reconciliation independently of provider observations.
do $patch$
declare d text; a text;
begin
 select pg_get_functiondef('mizizi_private.read_recording_research_batch_results_v1(uuid[])'::regprocedure) into strict d;
 a:=$a$'initialKnowledge',coalesce($a$;
 if strpos(d,a)=0 then raise exception 'Knowledge report anchor missing'; end if;
 execute replace(d,a,$a$'registryKnowledge',mizizi_private.recording_knowledge_context_v1(
   mizizi_private.recording_knowledge_completed_subject_v1(j.id)),
   'determinationEventId',split_part(j.input_payload->>'reason',':',2),
   'determinationRevision',split_part(j.input_payload->>'reason',':',3)::int,
   'policySha',split_part(j.input_payload->>'reason',':',4),
   'initialKnowledge',coalesce($a$);
end $patch$;

-- A dedicated outcome for complete internal satisfaction, verified by the
-- server. It is not a provider observation or a false unavailable result.
do $patch$
declare d text; a text;
begin
 select pg_get_functiondef('mizizi_private.record_recording_research_source_attempt_v1(uuid,text,text,text,int,int)'::regprocedure) into strict d;
 a:=$a$p_status not in ('observed','no_evidence','unavailable','not_authorized','failed')$a$;
 if strpos(d,a)=0 then raise exception 'Source status anchor missing'; end if;
 d:=replace(d,a,$a$p_status not in ('observed','no_evidence','unavailable','not_authorized','failed','registry_satisfied')$a$);
 a:=$a$attempts:=s->'sourceAttempts';$a$;
 if strpos(d,a)=0 then raise exception 'Source journal anchor missing'; end if;
 execute replace(d,a,$a$if p_status='registry_satisfied' and (
   p_actual<>0 or p_candidates<>0 or jsonb_typeof(s->'grantDimensions') is distinct from 'array'
   or not coalesce((mizizi_private.recording_knowledge_context_v1(s)->'satisfiedDimensions') @> (s->'grantDimensions'),false))
   then raise exception 'Registry satisfaction unproven' using errcode='42501'; end if;
 $a$||a);
end $patch$;

-- Do not count a previous event as a newly/currently admitted ISRC. Keep the
-- historical total separately. Existing duration execution remains governed.
do $patch$
declare d text; a text;
begin
 select pg_get_functiondef('mizizi_private.admit_recording_research_grant_knowledge_v1(uuid)'::regprocedure) into strict d;
 a:=$a$where b.grant_id=p_grant;$a$;
 if strpos(d,a)=0 then raise exception 'ISRC history count anchor missing'; end if;
 d:=replace(d,a,a||$a$
 n_historical_isrc:=n_isrc;
 select count(distinct b.job_id)::integer into n_isrc
 from mizizi_private.recording_research_grant_jobs_v1 b
 cross join lateral mizizi_private.recording_knowledge_completed_subject_v1(b.job_id) subj(s)
 cross join lateral jsonb_array_elements(mizizi_private.recording_knowledge_decisions_v1(subj.s)) e
 where b.grant_id=p_grant and e->>'claim'='registry.recording.isrc.admission' and e->>'current'='true';
 $a$);
 d:=replace(d,'n_isrc integer:=0;','n_isrc integer:=0; n_historical_isrc integer:=0;');
 d:=replace(d,$a$jsonb_build_object('isrc',n_isrc,'duration',n_duration)$a$,
  $a$jsonb_build_object('isrc',n_isrc,'historicalIsrc',n_historical_isrc,'duration',n_duration)$a$);
 execute d;
end $patch$;

-- Keep existing Admin totals compatible. Distinguish a catalogue hit from a
-- linked Track, and reuse from a mutation. Only count current ISRC decisions.
do $patch$
declare d text; a text;
begin
 select pg_get_functiondef('mizizi_private.admit_recording_grant_enrichment_v1(uuid,text)'::regprocedure) into strict d;
 d:=replace(d,'dim text; keys text[];', $a$dim text; keys text[]; knowledge jsonb; registry_satisfied boolean; reconciliation jsonb:='[]';$a$);
 a:=$a$a:=mizizi_private.recording_enrichment_assessment_v1(x.job_id,p_policy);$a$;
 if strpos(d,a)=0 then raise exception 'Grant knowledge anchor missing'; end if;
 d:=replace(d,a,a||$a$
  knowledge:=mizizi_private.recording_knowledge_context_v1(mizizi_private.recording_knowledge_completed_subject_v1(x.job_id));
  if knowledge is not null then
   reconciliation:=reconciliation||jsonb_build_array(jsonb_build_object('recordingId',knowledge->'recordingId',
    'determinationEventId',knowledge->'determinationEventId','determinationRevision',knowledge->'determinationRevision',
    'lookupStatus',knowledge->'lookupStatus','boundTrackId',knowledge->'boundTrackId','matchedTrackId',knowledge->'matchedTrackId',
    'candidateCount',jsonb_array_length(knowledge->'candidates'),'collisionCount',jsonb_array_length(knowledge->'cohortCollisions'),
    'dimensions',(select jsonb_object_agg(k->>'dimension',jsonb_build_object('status',k->>'status','reason',k->>'reason'))
      from jsonb_array_elements(knowledge->'dimensions') k where k->>'status'<>'outside_scope')));
  end if;
 $a$);
 a:=$a$if dim='registry' then discovered:=s->>'trackId' is not null; end if;$a$;
 if strpos(d,a)=0 then raise exception 'Registry discovery anchor missing'; end if;
 d:=replace(d,a,$a$
   registry_satisfied:=coalesce((knowledge->'satisfiedDimensions') ? dim,false);
   if dim='registry' then discovered:=coalesce(jsonb_array_length(knowledge->'candidates')>0,false); end if;
   discovered:=discovered or registry_satisfied or exists(select 1 from jsonb_array_elements(knowledge->'dimensions') k
     where k->>'dimension'=dim and k->>'status' in ('supported','established_retained'));
 $a$);
 a:=$a$-- Conflicts take precedence over a partial admission in the summary.$a$;
 if strpos(d,a)=0 then raise exception 'Summary conflict anchor missing'; end if;
 d:=replace(d,a,$a$
   if dim='isrc' then applied:=exists(select 1 from jsonb_array_elements(knowledge->'decisions') e
    where e->>'claim'='registry.recording.isrc.admission' and e->>'current'='true'); end if;
   if dim='duration' then
    applied:=exists(select 1 from jsonb_array_elements(knowledge->'decisions') e
      where e->>'claim'='registry.recording.duration.admission' and e->>'current'='true');
   end if;
   contested:=contested or exists(select 1 from jsonb_array_elements(knowledge->'dimensions') k where k->>'dimension'=dim and k->>'status'='contested');
 $a$||a);
 d:=replace(d,$a$'awaitingReview',0,'conflicting',0,'unavailable',0)$a$,$a$'awaitingReview',0,'conflicting',0,'unavailable',0,'registrySatisfied',0)$a$);
 a:=$a$elsif applied then cell:=jsonb_set(cell,'{automaticallyApplied}',to_jsonb((cell->>'automaticallyApplied')::int+1));$a$;
 if strpos(d,a)=0 then raise exception 'Summary disposition anchor missing'; end if;
 d:=replace(d,a,$a$elsif registry_satisfied then cell:=jsonb_set(cell,'{registrySatisfied}',to_jsonb((cell->>'registrySatisfied')::int+1));
   $a$||a);
 d:=replace(d,$a$if s is null then cell:=jsonb_set(cell,$a$,$a$if s is null and knowledge is null then cell:=jsonb_set(cell,$a$);
 d:=replace(d,$a$'enrichmentDecisions',n,'outcomes',report$a$,$a$'enrichmentDecisions',n,'outcomes',report,'registryReconciliation',reconciliation$a$);
 execute d;
end $patch$;
commit;
