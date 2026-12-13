BEGIN;
SET LOCAL SESSION AUTHORIZATION postgres;
SET LOCAL session_replication_role=replica;
DO $fixture$
DECLARE
  actor uuid := 'd3300000-0000-4000-8000-000000000001';
  aid uuid := gen_random_uuid(); rid uuid := gen_random_uuid(); vid uuid := gen_random_uuid();
  author_id uuid := gen_random_uuid(); person_id uuid := gen_random_uuid(); no_work uuid := gen_random_uuid();
  private_id uuid := gen_random_uuid(); org_id uuid := gen_random_uuid();
  pc uuid := gen_random_uuid(); oc uuid := gen_random_uuid();
  playlist_id uuid := gen_random_uuid(); playlist_resource uuid := gen_random_uuid(); playlist_version uuid := gen_random_uuid();
  artist uuid; release_id uuid; track_id uuid; artist_slug text; track_slug text; n int; j int;
BEGIN
  IF current_database() NOT LIKE 'wkseo_chart_fixture_%' THEN RAISE EXCEPTION 'Clone-only fixture'; END IF;
  IF EXISTS(SELECT 1 FROM public.wk_article_publication_snapshots WHERE is_active) THEN RAISE EXCEPTION 'Unexpected baseline publications'; END IF;
  -- Public Article and an unindexed mutable draft.
  INSERT INTO public.wk_articles(id,slug,title,excerpt,content_html,author,wp_status,published_at,modified_at) VALUES
    (aid,'wkseo-fixture-article','WKSEO Fixture Article','Published article summary','<p>Synthetic published article.</p>','WKSEO Fixture Author','publish',now(),now()),
    (gen_random_uuid(),'wkseo-private-draft','WKSEO-PRIVATE-DRAFT','Not public','<p>Private fixture</p>','Private','draft',NULL,now());
  INSERT INTO editorial.resources(id,resource_kind,visibility,lifecycle_state,owner_id,created_by,current_published_version_id) VALUES
    (rid,'article','public','published',actor,actor,vid),
    (playlist_resource,'playlist','public','published',actor,actor,playlist_version);
  INSERT INTO editorial.article_resources(resource_id,article_id) VALUES(rid,aid);
  INSERT INTO editorial.article_versions(id,resource_id,article_id,version_number,version_kind,source_draft_version,slug,title,excerpt,content_html,author_display,owner_id,lifecycle_state,wp_status,published_at,created_by,content_fingerprint)
    VALUES(vid,rid,aid,1,'published',1,'wkseo-fixture-article','WKSEO Fixture Article','Published article summary','<p>Synthetic published article.</p>','WKSEO Fixture Author',actor,'published','publish',now(),actor,repeat('a',64));
  INSERT INTO public.wk_article_publication_snapshots(article_id,resource_id,version_id,slug,title,excerpt,content_html,author,published_at,modified_at,wp_status,is_active,first_published_at,last_materially_updated_at,published_by)
    VALUES(aid,rid,vid,'wkseo-fixture-article','WKSEO Fixture Article','Published article summary','<p>Synthetic published article.</p>','WKSEO Fixture Author',now(),now(),'publish',true,now(),now(),actor);
  UPDATE public.wk_article_publication_snapshots SET hero_image_url='https://example.invalid/wkseo-fixture-hero.jpg' WHERE article_id=aid;
  UPDATE public.wk_articles SET hero_image_url='https://example.invalid/wkseo-fixture-hero.jpg' WHERE id=aid;
  UPDATE editorial.article_versions SET hero_image_url='https://example.invalid/wkseo-fixture-hero.jpg' WHERE id=vid;
  INSERT INTO editorial.resource_aliases(resource_id,path,is_canonical,created_by) VALUES(rid,'/magazine/wkseo-fixture-article',true,actor);
  -- Public Person with eligible current work; no-work and private negatives.
  INSERT INTO public.registry_authors(id,slug,name,source_ingestion_run_id,source_staging_record_id,bio)
    VALUES(author_id,'wkseo-fixture-author','WKSEO Fixture Author',gen_random_uuid(),gen_random_uuid(),'Synthetic public author');
  INSERT INTO editorial.resources(id,resource_kind,visibility,lifecycle_state,created_by) VALUES
    (person_id,'person','public','active',actor),(no_work,'person','public','active',actor),(private_id,'person','internal','active',actor),(org_id,'organization','public','active',actor);
  INSERT INTO editorial.people(resource_id,created_by,updated_by) VALUES(person_id,actor,actor),(no_work,actor,actor),(private_id,actor,actor);
  INSERT INTO editorial.person_identity_links(person_resource_id,registry_author_id,link_method,link_reason,created_by)
    VALUES(person_id,author_id,'registry_author_provisioning','Synthetic fixture',actor);
  INSERT INTO editorial.resource_aliases(resource_id,path,is_canonical,created_by) VALUES
    (person_id,'/people/wkseo-fixture-author',true,actor),(no_work,'/people/wkseo-no-work',true,actor),(private_id,'/people/wkseo-private-person',true,actor),(org_id,'/organizations/wkseo-fixture-org',true,actor);
  INSERT INTO editorial.organizations(resource_id,display_name,description,created_by,updated_by)
    VALUES(org_id,'WKSEO Fixture Organization','Synthetic organization',actor,actor);
  INSERT INTO editorial.credits(id,credit_role,registry_author_id,registry_author_slug_snapshot,display_name_snapshot,created_by)
    VALUES(pc,'author',author_id,'wkseo-fixture-author','WKSEO Fixture Author',actor);
  INSERT INTO editorial.credits(id,credit_role,organization_resource_id,display_name_snapshot,created_by)
    VALUES(oc,'author',org_id,'WKSEO Fixture Organization',actor);
  INSERT INTO editorial.credit_governance(credit_id,public_safe,credit_state,updated_by) VALUES(pc,true,'active',actor),(oc,true,'active',actor);
  INSERT INTO editorial.resource_credits(resource_id,resource_kind,target_version_type,target_version_id,credit_id,is_primary,public_safe,display_order,created_by)
    VALUES(rid,'article','article_version',vid,pc,false,true,1,actor),(rid,'article','article_version',vid,oc,true,true,0,actor);
  -- Published Playlist and draft without a publication snapshot.
  INSERT INTO public.wk_playlists(id,title,slug,description,status,published_at,created_by) VALUES
    (playlist_id,'WKSEO Fixture Playlist','wkseo-fixture-playlist','Synthetic playlist','published',now(),actor),
    (gen_random_uuid(),'WKSEO-PRIVATE-PLAYLIST','wkseo-private-playlist','Private draft','draft',NULL,actor);
  INSERT INTO editorial.playlist_resources(resource_id,playlist_id) VALUES(playlist_resource,playlist_id);
  INSERT INTO editorial.playlist_versions(id,resource_id,playlist_id,version_number,version_kind,source_authority_revision,title,slug,status,item_count,content_fingerprint,created_by)
    VALUES(playlist_version,playlist_resource,playlist_id,1,'published',1,'WKSEO Fixture Playlist','wkseo-fixture-playlist','published',0,repeat('b',64),actor);
  INSERT INTO editorial.playlist_publication_snapshots(resource_id,playlist_id,version_id,command_receipt_id,slug,title,description,item_count,content_fingerprint,payload,published_at,first_published_at,published_by)
    VALUES(playlist_resource,playlist_id,playlist_version,gen_random_uuid(),'wkseo-fixture-playlist','WKSEO Fixture Playlist','Synthetic playlist',0,repeat('b',64),'{}'::jsonb,now(),now(),actor);
  INSERT INTO editorial.resource_aliases(resource_id,path,is_canonical,created_by) VALUES(playlist_resource,'/playlists/wkseo-fixture-playlist',true,actor);
  INSERT INTO public.registry_genres(slug,name,status) VALUES('wkseo-fixture-genre','WKSEO Fixture Genre','active'),('wkseo-private-genre','Private genre','archived');
  INSERT INTO public.registry_labels(slug,name,normalized_name,status) VALUES('wkseo-fixture-label','WKSEO Fixture Label','wkseo fixture label','active');
  INSERT INTO public.guides(slug,title,excerpt,status,metadata) VALUES('wkseo-fixture-guide','WKSEO Fixture Guide','Synthetic field guide','published','{"post_type":"wk_field_guide"}'::jsonb);
  -- More than the PostgREST cap and manifest floor; each Artist scope stays
  -- below the public 500-credit limit. Actual Track authority is exercised.
  FOR n IN 1..10 LOOP
    artist:=gen_random_uuid(); release_id:=gen_random_uuid(); artist_slug:='wkseo-corpus-artist-'||n;
    INSERT INTO public.registry_artists(id,slug,display_name,normalized_name,status,artist_type) VALUES(artist,artist_slug,'WKSEO Corpus Artist '||n,'wkseo corpus artist '||n,'active','solo');
    INSERT INTO public.registry_releases(id,slug,title,normalized_title,release_type,status) VALUES(release_id,'wkseo-corpus-album-'||n,'WKSEO Corpus Album '||n,'wkseo corpus album '||n,'album','active');
    INSERT INTO public.registry_release_artists(release_id,artist_id,artist_slug,artist_name_text,role,is_primary,is_featured,credit_order,source,confidence,status,metadata) VALUES(release_id,artist,artist_slug,'WKSEO Corpus Artist '||n,'primary',true,false,1,'fixture',100,'active','{}');
    FOR j IN 1..310 LOOP
      track_id:=gen_random_uuid(); track_slug:='wkseo-corpus-song-'||n||'-'||j;
      INSERT INTO public.registry_tracks(id,slug,title,normalized_title,release_id,duration_ms,status) VALUES(track_id,track_slug,'WKSEO Corpus Song '||n||' '||j,'wkseo corpus song '||n||' '||j,release_id,180000,'active');
      INSERT INTO public.registry_track_artists(track_id,artist_id,artist_slug,artist_name_text,role,is_primary,is_featured,credit_order,source,confidence,status,metadata) VALUES(track_id,artist,artist_slug,'WKSEO Corpus Artist '||n,'primary',true,false,1,'fixture',100,'active','{}');
      IF j<=2 THEN
        INSERT INTO public.registry_release_tracks(release_id,track_id,disc_number,track_number,source,confidence,status,metadata) VALUES(release_id,track_id,1,j,'fixture',100,'active','{}');
      END IF;
    END LOOP;
  END LOOP;
  INSERT INTO public.registry_tracks(slug,title,normalized_title,status) VALUES('wkseo-private-track','Private Track','wkseo private track','archived');
  INSERT INTO public.registry_provider_sources(entity_type,entity_id,provider,status,metadata)
    SELECT 'artist',id,'fixture','active',jsonb_build_object('image','https://example.invalid/wkseo-fixture-provider.jpg') FROM public.registry_artists WHERE slug='wkseo-fixture-artist';
  INSERT INTO public.registry_provider_sources(entity_type,entity_id,provider,status,metadata)
    SELECT 'track',id,'fixture','active',jsonb_build_object('image','https://example.invalid/wkseo-wrong-entity.jpg') FROM public.registry_artists WHERE slug='wkseo-fixture-artist';
END $fixture$;
SET LOCAL session_replication_role=origin;
COMMIT;

-- Exercise the actually deployed Media path, not only a null-cover fixture.
BEGIN;
SET LOCAL SESSION AUTHORIZATION postgres;
SET LOCAL session_replication_role=replica;
DO $media_fixture$
DECLARE
 actor constant uuid:='d3300000-0000-4000-8000-000000000001';
 aid constant uuid:='d3300000-0000-4000-8000-000000000005';
 gid constant uuid:='d3300000-0000-4000-8000-000000000006';
 fid constant uuid:='d3300000-0000-4000-8000-000000000007';
 rid constant uuid:='d3300000-0000-4000-8000-000000000008';
BEGIN
 IF current_database() NOT LIKE 'wkseo_chart_fixture_%' THEN RAISE EXCEPTION 'Clone-only Media fixture'; END IF;
 INSERT INTO media.file_objects(id,sha256,byte_size,mime_type,storage_provider,storage_path,delivery_url,verification_state,verified_by,verified_at)
 VALUES(fid,repeat('e',64),100,'image/jpeg','fixture','wkseo-fixture-cover.jpg','https://example.invalid/wkseo-fixture-cover.jpg','verified',actor,now());
 INSERT INTO media.assets(id,asset_kind,title,lifecycle_state,current_revision_id,current_governance_version_id) VALUES(aid,'image','WKSEO Fixture Cover','active',rid,gid);
 INSERT INTO media.asset_governance_versions(id,asset_id,version_number,rights_status,consent_status,source_protection_class,public_safety_state)
 VALUES(gid,aid,1,'owned','not_required','public','approved_public');
 INSERT INTO media.asset_revisions(id,asset_id,revision_number,original_file_object_id,replacement_reason) VALUES(rid,aid,1,fid,'Synthetic acceptance');
 UPDATE editorial.playlist_versions SET cover_asset_id=aid,cover_asset_revision_id=rid WHERE slug='wkseo-fixture-playlist';
 IF NOT FOUND THEN RAISE EXCEPTION 'Missing fixture Playlist version'; END IF;
 UPDATE editorial.playlist_publication_snapshots SET payload=jsonb_set(payload,'{cover}',jsonb_build_object('url','https://example.invalid/wkseo-fixture-cover.jpg'),true) WHERE slug='wkseo-fixture-playlist';
 IF NOT FOUND THEN RAISE EXCEPTION 'Missing fixture Playlist snapshot'; END IF;
END $media_fixture$;
COMMIT;
