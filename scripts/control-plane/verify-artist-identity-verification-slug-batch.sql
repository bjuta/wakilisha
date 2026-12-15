-- #1479 permanent independent read-only verifier for the exact-slug adapter.
begin read only;
do $verify$
declare
  fn regprocedure := to_regprocedure('public.community_get_artist_verification_slug_batch(text[])');
  slugs text[];
  n integer;
  actual jsonb;
  expected jsonb;
begin
  if fn is null then raise exception 'missing Artist slug verification reader'; end if;
  if not exists(select 1 from pg_proc where oid=fn and prosecdef and provolatile='s'
    and 'search_path=pg_catalog'=any(proconfig)) then raise exception 'unsafe slug reader configuration'; end if;
  if exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
    where p.oid=fn and acl.grantee=0 and acl.privilege_type='EXECUTE')
    or not has_function_privilege('anon',fn,'EXECUTE')
    or not has_function_privilege('authenticated',fn,'EXECUTE')
    or has_function_privilege('service_role',fn,'EXECUTE') then raise exception 'slug reader privilege boundary'; end if;
  if has_column_privilege('anon','public.registry_artists','id','SELECT')
    or has_table_privilege('anon','public.artist_representations','SELECT') then raise exception 'Registry privacy boundary changed'; end if;
  if pg_get_functiondef(fn) !~ 'community_get_artist_verification_batch' then raise exception 'slug reader does not reuse UUID authority'; end if;
  select count(*) into n from public.community_get_artist_verification_slug_batch('{}'::text[]);
  if n<>0 then raise exception 'nonempty empty-input result'; end if;
  select count(*) into n from public.community_get_artist_verification_slug_batch(array[null::text,'']);
  if n<>0 then raise exception 'null/blank slug result'; end if;
  begin
    perform * from public.community_get_artist_verification_slug_batch(null::text[]);
    raise exception 'null array accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform * from public.community_get_artist_verification_slug_batch(array_fill('x'::text,array[101]));
    raise exception 'oversized array accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform * from public.community_get_artist_verification_slug_batch(array_fill('x'::text,array[2,2]));
    raise exception 'multidimensional array accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform * from public.community_get_artist_verification_slug_batch(array[repeat('x',1025)]);
    raise exception 'oversized slug accepted';
  exception when invalid_parameter_value then null; end;
  select coalesce(array_agg(s.slug),'{}'::text[]) into slugs from (
    select a.slug from public.registry_artists a where a.status='active' and a.slug<>''
    order by exists(select 1 from public.artist_representations r where r.artist_id=a.id and r.status='active') desc,a.id limit 48
  ) s;
  select coalesce(jsonb_object_agg(a.slug,v.official),'{}'::jsonb) into expected
    from public.registry_artists a join public.community_get_artist_verification_batch(array(select b.id from public.registry_artists b where b.status='active' and b.slug=any(slugs))) v on v.artist_id=a.id;
  select coalesce(jsonb_object_agg(artist_slug,official),'{}'::jsonb),count(*) into actual,n
    from public.community_get_artist_verification_slug_batch(slugs||slugs);
  if actual is distinct from expected or n<>cardinality(slugs) then raise exception 'slug/UUID parity or deduplication failure'; end if;
  raise notice 'SLUG_VERIFICATION_SAMPLE_COUNT=%',cardinality(slugs);
end;
$verify$;
rollback;
select 'ARTIST_VERIFICATION_SLUG_AUTHORITY=PASS';
