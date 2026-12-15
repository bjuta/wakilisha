-- #1479 permanent independent read-only verifier. Run as privileged operator.
-- No fixture writes: lifecycle fixtures are a separate disposable-only gate.
do $verify$
declare
  fn regprocedure := to_regprocedure('public.community_get_artist_verification_batch(uuid[])');
  actor_fn regprocedure := to_regprocedure('private.community_present_post_actor(text,uuid,uuid)');
  ids uuid[];
  missing_id uuid := '00000000-0000-0000-0000-000000000000';
  n integer;
  expected integer;
  row_data record;
  actual_actor jsonb;
begin
  if fn is null or actor_fn is null then
    raise exception 'ARTIST_VERIFICATION: missing reader';
  end if;
  if not exists (select 1 from pg_proc where oid=fn and prosecdef and provolatile='s'
      and 'search_path=pg_catalog'=any(proconfig)) then
    raise exception 'ARTIST_VERIFICATION: unsafe function configuration';
  end if;
  if exists (select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
      where p.oid=fn and acl.grantee=0 and acl.privilege_type='EXECUTE')
     or not has_function_privilege('anon',fn,'EXECUTE')
     or not has_function_privilege('authenticated',fn,'EXECUTE')
     or has_function_privilege('anon',actor_fn,'EXECUTE')
     or has_function_privilege('authenticated',actor_fn,'EXECUTE') then
    raise exception 'ARTIST_VERIFICATION: function privilege boundary';
  end if;
  if has_table_privilege('anon','public.artist_representations','SELECT') then
    raise exception 'ARTIST_VERIFICATION: anonymous direct representation read';
  end if;
  if pg_get_functiondef(actor_fn) !~* 'artist_representations'
     or pg_get_functiondef(actor_fn) !~* 'representation[.]status[[:space:]]*=[[:space:]]*''active'''
     or pg_get_functiondef(actor_fn) ~* '''official''[[:space:]]*,[[:space:]]*true' then
    raise exception 'ARTIST_VERIFICATION: Post actor still infers official';
  end if;
  select count(*) into n from public.community_get_artist_verification_batch('{}'::uuid[]);
  if n<>0 then raise exception 'ARTIST_VERIFICATION: empty input'; end if;
  if exists (select 1 from public.registry_artists where id=missing_id) then
    raise exception 'ARTIST_VERIFICATION: missing-ID fixture collision';
  end if;
  if exists (select 1 from public.community_get_artist_verification_batch(array[missing_id,null::uuid])) then
    raise exception 'ARTIST_VERIFICATION: unknown/null ID exposed';
  end if;
  begin
    perform * from public.community_get_artist_verification_batch(array_fill(missing_id,array[101]));
    raise exception 'ARTIST_VERIFICATION: oversized batch accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform * from public.community_get_artist_verification_batch(null::uuid[]);
    raise exception 'ARTIST_VERIFICATION: null batch accepted';
  exception when invalid_parameter_value then null;
  end;
  -- Prefer represented Artists, then fill the sample with ordinary Artists.
  select coalesce(array_agg(s.id),'{}'::uuid[]) into ids
  from (select artist.id from public.registry_artists artist
        where artist.status='active'
        order by exists(select 1 from public.artist_representations r where r.artist_id=artist.id and r.status='active') desc, artist.id
        limit 48) s;
  expected := cardinality(ids);
  select count(*) into n from public.community_get_artist_verification_batch(ids || ids || array[missing_id,null::uuid]);
  if n<>expected then raise exception 'ARTIST_VERIFICATION: deduplication or active ID mismatch'; end if;
  for row_data in select * from public.community_get_artist_verification_batch(ids) loop
    if row_data.official is distinct from (public.community_get_artist_public_presentation(row_data.artist_id)->>'official')::boolean then
      raise exception 'ARTIST_VERIFICATION: profile parity failure';
    end if;
    actual_actor := private.community_present_post_actor('artist',null,row_data.artist_id);
    if actual_actor is null or (actual_actor->>'id')::uuid is distinct from row_data.artist_id
       or (actual_actor->>'official')::boolean is distinct from row_data.official then
      raise exception 'ARTIST_VERIFICATION: Post actor parity failure';
    end if;
  end loop;
  raise notice 'ARTIST_VERIFICATION_SAMPLE_COUNT=%',expected;
end;
$verify$;

-- Exercise the actual public role, not just the owner's function access.
-- No data writes are made by these transactions.
begin read only;
set local role anon;
select count(*) as anon_empty_batch_count from public.community_get_artist_verification_batch('{}'::uuid[]);
rollback;
begin read only;
set local role authenticated;
select count(*) as authenticated_empty_batch_count from public.community_get_artist_verification_batch('{}'::uuid[]);
rollback;
select 'ARTIST_IDENTITY_VERIFICATION_AUTHORITY=PASS' as receipt;
