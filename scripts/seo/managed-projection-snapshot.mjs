// Candidate, not activation authority. Read-only single-statement projection input.
// Keep private source tables digest-only; expose only explicitly reviewed SEO inputs.
const PROJECT = 'pgzizndxdyhqmtyywjmt';
const ROLE = 'supabase_read_only_user';
const PROTOCOL = 'wk-seo-managed-projection-input-v1';
const MAX_ROWS = 20000, MAX_TOTAL = 100000, MAX_BYTES = 16 * 1024 * 1024;
const fail = m => { throw new Error('[managed-projection-snapshot] ' + m); };
const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const fields = s => s.split(',');
// Only fields already consumed by the exact shared SEO projection. Explicit predicates
// exclude unpublished Articles, inactive Registry entities and unrelated credit rows.
// Draft release candidates are separately counted and cause a HOLD, not an export.
const SPEC = Object.freeze({
  wk_article_publication_snapshots: {cols:'id,article_id,resource_id,version_id,slug,title,excerpt,seo,author,published_at,modified_at,hero_image_url,hero_image_id,is_active,wp_status,updated_at',where:"r.is_active AND r.wp_status='publish'"},
  registry_artists:{cols:'id,slug,display_name,normalized_name,bio,artist_type,public_image_url,metadata,status,created_at,updated_at',where:"r.status='active'"},
  registry_tracks:{cols:'id,slug,title,normalized_title,artwork_url,metadata,status,created_at,updated_at,duration_ms,release_id,isrc',where:"r.status='active'"},
  registry_releases:{cols:'id,slug,title,normalized_title,release_date,artwork_url,description,metadata,status,created_at,updated_at,label_id',where:"r.status='active'"},
  registry_release_tracks:{cols:'id,release_id,track_id,track_number,disc_number,status',where:"r.status='active' AND EXISTS (SELECT 1 FROM public.registry_releases a WHERE a.id=r.release_id AND a.status='active') AND EXISTS (SELECT 1 FROM public.registry_tracks t WHERE t.id=r.track_id AND t.status='active')"},
  registry_release_artists:{cols:'id,release_id,artist_id,artist_slug,artist_name_text,display_credit,is_primary,is_featured,credit_order,status',where:"r.status IN ('active','shadow') AND EXISTS (SELECT 1 FROM public.registry_releases a WHERE a.id=r.release_id AND a.status='active')"},
  registry_track_artists:{cols:'id,track_id,artist_id,artist_slug,artist_name_text,display_credit,is_primary,is_featured,credit_order,status',where:"r.status='active' AND EXISTS (SELECT 1 FROM public.registry_tracks t WHERE t.id=r.track_id AND t.status='active')"},
  registry_genres:{cols:'id,slug,name,description,metadata,status,updated_at',where:"r.status='active'"},
  registry_labels:{cols:'id,slug,name,description,metadata,status,updated_at',where:"r.status='active'"},
  wk_guides:{cols:'id,slug,title,excerpt,wp_status,created_at,updated_at,hero_url,metadata',where:"r.wp_status='publish'"},
  // The current projection enumerates Authors but never emits registry_authors routes.
  // Its governed People rows come from the private public-resolver projection instead.
  // Exclude legacy Author detail entirely. Full shared-renderer parity is a release gate.
  registry_authors:{cols:'id,slug,name,bio,avatar_url,cover_url,updated_at',where:'false'},
  wk_chart_programs_v2:{cols:'id,series_slug,public_slug,market_slug,public_label,default_methodology_version,chart_size,updated_at',where:'true'},
  wk_chart_editions_v2:{cols:'id,program_id,edition_slug,edition_date,edition_label,entry_count,status,published_at,updated_at',where:"r.status='published'"},
  registry_provider_sources:{cols:'id,entity_type,entity_id,provider,metadata,status',where:"r.status='active' AND ((r.entity_type='artist' AND EXISTS (SELECT 1 FROM public.registry_artists a WHERE a.id=r.entity_id AND a.status='active')) OR (r.entity_type='track' AND EXISTS (SELECT 1 FROM public.registry_tracks t WHERE t.id=r.entity_id AND t.status='active')) OR (r.entity_type='release' AND EXISTS (SELECT 1 FROM public.registry_releases a WHERE a.id=r.entity_id AND a.status='active')))"},
  seo_content_overrides:{cols:'id,target_url,title,description,social_title,social_description,applied_at,updated_at,status',where:"r.status='active'"},
});
for (const def of Object.values(SPEC)) Object.freeze(def);
const META_TEXT = fields('primary_artist_slug,artist_slug,title,headline,seo_title,name,display_name,artist_name,display_title,normalized_title,artist,primary_artist_name,artists,label_name,seo_description,meta_description,excerpt,dek,summary,description,bio,full_bio,post_excerpt,hero_image_url,hero_url,heroUrl,featured_image_url,featured_image,image_url,public_image_url,publicImageUrl,public_image,portrait_image,profile_image_url,avatar_url,thumbnail_url,artwork_url,cover_image_url,logo_url,apple_music_artwork_url,spotify_image_url,spotify_artwork_url,spotify_profile_image_url,spotify_album_image_url,published_at,post_date,created_at,release_date,date');
const META_IMAGES = fields('spotify_images,spotify_image,spotify,images,image,artwork,cover,album,artist,raw_payload,provider_payload');
const META_KEYS = new Set([...META_TEXT,...META_IMAGES]);
const q = n => '"'+n+'"';
const lit = s => "'"+s.replaceAll("'","''")+"'";
const arraySql = list => 'ARRAY['+list.map(lit).join(',')+']::text[]';
function projectionColumn(table,col) {
  if (col==='metadata') {
    if (table==='registry_provider_sources') return 'to_jsonb(platform_private.seo_snapshot_image_v1(r.metadata,0)) AS metadata';
    return `platform_private.seo_snapshot_metadata_v1(r.metadata,${arraySql(META_TEXT)},${arraySql(META_IMAGES)}) AS metadata`;
  }
  if (col==='seo') return `jsonb_build_object('title',r.seo->'title','description',r.seo->'description') AS seo`;
  return 'r.'+q(col);
}
// A subquery suitable for embedding in the same top-level SELECT as source
// fingerprints, restricted resolver results and immutable Magazine evidence.
// Does NOT call the old repeatable-transaction-only SQL functions.
function projectionSnapshotSql() {
  const ctes=[], pairs=[], counts=[];
  for (const [i,[table,def]] of Object.entries(SPEC).entries()) {
    const alias='projection_'+i;
    ctes.push(`${alias} AS MATERIALIZED (SELECT ${fields(def.cols).map(c=>projectionColumn(table,c)).join(', ')} FROM public.${q(table)} r WHERE ${def.where} ORDER BY r.id LIMIT ${MAX_ROWS+1})`);
    pairs.push(`${lit(table)},(SELECT jsonb_build_object('count',count(*)::int,'rows',coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.id),'[]'::jsonb)) FROM ${alias} a)`);
    counts.push(`(SELECT count(*) FROM ${alias})`);
  }
  ctes.push(`draft_candidates AS MATERIALIZED (SELECT count(*)::int AS n FROM (SELECT r.id FROM public.registry_releases r JOIN public.registry_release_tracks l ON l.release_id=r.id AND l.status='active' JOIN public.registry_tracks t ON t.id=l.track_id AND t.status='active' WHERE r.status='draft' GROUP BY r.id HAVING count(*)>1 LIMIT ${MAX_ROWS+1}) a)`);
  // Active overrides are intentionally public SEO inputs; fail rather than return
  // any active override that targets an unreviewed/nonpublic URL shape.
  ctes.push(`unsafe_overrides AS MATERIALIZED (SELECT count(*)::int AS n FROM projection_${Object.keys(SPEC).length-1} WHERE target_url IS NULL OR target_url !~ '^(https://wakilisha[.]africa)?/([A-Za-z0-9/._-]*)$' OR target_url ~ '(^|/)(admin|auth|settings|preview|messages|profile|following)(/|$)' OR target_url LIKE '%//%' AND target_url NOT LIKE 'https://wakilisha.africa/%')`);
  ctes.push(`payload AS MATERIALIZED (SELECT jsonb_build_object(${pairs.join(',\n')}) AS data, ${counts.join('+')} AS total)`);
  return `WITH ${ctes.join(',\n')}\nSELECT jsonb_build_object('protocol',${lit(PROTOCOL)},'projectRef',${lit(PROJECT)},'role',current_user,'readOnly',current_setting('transaction_read_only'),'isolation',current_setting('transaction_isolation'),'snapshot',txid_current_snapshot()::text,'draftCandidateCount',draft_candidates.n,'unsafeOverrideCount',unsafe_overrides.n,'total',payload.total,'bytes',octet_length(payload.data::text),'relations',CASE WHEN draft_candidates.n=0 AND unsafe_overrides.n=0 AND payload.total<=${MAX_TOTAL} AND octet_length(payload.data::text)<=${MAX_BYTES} AND NOT EXISTS (SELECT 1 FROM jsonb_each(payload.data) e WHERE (e.value->>'count')::int>${MAX_ROWS}) THEN payload.data ELSE NULL END,'publicationActivationAuthority',false) AS evidence FROM payload CROSS JOIN draft_candidates CROSS JOIN unsafe_overrides`;
}
function exactKeys(x, keys) {return record(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));}
function primitive(x) {return x===null||typeof x==='string'||typeof x==='boolean'||typeof x==='number'&&Number.isFinite(x);}
function imageShape(x) {
  return primitive(x) || (Array.isArray(x)&&x.length<=1&&x.every(y=>typeof y==='string')) || (record(x)&&(Object.keys(x).length===0||exactKeys(x,['url'])&&typeof x.url==='string'));
}
function validateMetadata(table, row) {
  if (!Object.hasOwn(row,'metadata')) return;
  if(table==='registry_provider_sources') {if(row.metadata!==null&&typeof row.metadata!=='string')fail('Unrestricted provider payload');return;}
  if(!record(row.metadata)||Object.entries(row.metadata).some(([k,v])=>!META_KEYS.has(k)||!(META_IMAGES.includes(k)?imageShape(v):primitive(v))))fail('Unrestricted metadata field');
}
function validateSnapshot(snapshot) {
  const keys=['protocol','projectRef','role','readOnly','isolation','snapshot','draftCandidateCount','unsafeOverrideCount','total','bytes','relations','publicationActivationAuthority'];
  if(!exactKeys(snapshot,keys)||snapshot.protocol!==PROTOCOL||snapshot.projectRef!==PROJECT||snapshot.role!==ROLE||snapshot.readOnly!=='on'||!['read committed','repeatable read','serializable'].includes(snapshot.isolation)||typeof snapshot.snapshot!=='string'||!/^\d+:\d+:(?:\d+(?:,\d+)*)?$/.test(snapshot.snapshot)||snapshot.publicationActivationAuthority!==false)fail('Untrusted managed projection identity');
  if(snapshot.draftCandidateCount!==0||snapshot.unsafeOverrideCount!==0)fail('Unresolved nonpublic candidate');
  if(!Number.isSafeInteger(snapshot.bytes)||snapshot.bytes<0||snapshot.bytes>MAX_BYTES||!Number.isSafeInteger(snapshot.total)||snapshot.total<0||snapshot.total>MAX_TOTAL||!exactKeys(snapshot.relations,Object.keys(SPEC)))fail('Incomplete or oversized managed projection');
  if(Buffer.byteLength(JSON.stringify(snapshot.relations),'utf8')>MAX_BYTES)fail('Projection bytes exceed budget');
  let total=0;
  for(const [table,def] of Object.entries(SPEC)) {
    const rel=snapshot.relations[table], cols=fields(def.cols);
    if(!exactKeys(rel,['count','rows'])||!Number.isSafeInteger(rel.count)||rel.count<0||rel.count>MAX_ROWS||!Array.isArray(rel.rows)||rel.rows.length!==rel.count)fail('Relation count mismatch: '+table);
    if(table==='registry_authors'&&rel.count!==0)fail('Unapproved legacy Author detail');
    const ids=new Set();
    for(const row of rel.rows) {
      if(!exactKeys(row,cols)||typeof row.id!=='string'||!row.id||!(/^[A-Za-z0-9_.:-]+$/.test(row.id))||ids.has(row.id))fail('Invalid or duplicate relation identity: '+table);
      ids.add(row.id);
      for(const [k,v] of Object.entries(row))if(k!=='metadata'&&k!=='seo'&&!primitive(v))fail('Unexpected non-scalar projected field: '+table+'.'+k);
      if(Object.hasOwn(row,'seo')&&(!exactKeys(row.seo,['title','description'])||!Object.values(row.seo).every(primitive)))fail('Unrestricted Article SEO data');
      validateMetadata(table,row);
      if(Object.hasOwn(row,'status')) {
        const allowed=table==='registry_release_artists'?['active','shadow']:table==='wk_chart_editions_v2'?['published']:['active'];
        if(!allowed.includes(row.status))fail('Ineligible source row: '+table);
      }
      if(table==='wk_article_publication_snapshots'&&(!row.is_active||row.wp_status!=='publish')||table==='wk_guides'&&row.wp_status!=='publish')fail('Unpublished content');
    }
    total+=rel.count;
  }
  if(total!==snapshot.total)fail('Global projection row count mismatch');
  return snapshot;
}
const MAX_QUERIES=500;
const ORDERABLE=new Set(['id','release_id','track_id','credit_order']);
function compare(a,b,asc){
  if(a===b)return 0;
  if(a===null)return asc?1:-1;
  if(b===null)return asc?-1:1;
  if(typeof a!==typeof b||!['string','number'].includes(typeof a)||typeof a==='string'&&(!/^[A-Za-z0-9_.:-]+$/.test(a)||!(/^[A-Za-z0-9_.:-]+$/.test(b))))fail('Unsupported offline sort value');
  return (a<b?-1:1)*(asc?1:-1);
}
// Query-only facade for the existing canonical TS renderer. No database/network
// client and no mutation methods. Mirrors its exact bounded query operations.
function createSnapshotReader(snapshot,{now=()=>Date.now(),budgetMs=60000}={}) {
  validateSnapshot(snapshot);
  // Freeze a detached copy; caller mutation cannot mix snapshots between pages.
  const relations=structuredClone(snapshot.relations);
  let queries=0;const start=now();
  const spend=n=>{queries+=n;if(queries>MAX_QUERIES||now()-start>budgetMs)fail('Offline projection read budget exceeded');};
  return {
    get queryCount(){return queries;},
    from(table){
      if(!Object.hasOwn(SPEC,table))fail('Unreviewed projection relation');
      const allowed=new Set(fields(SPEC[table].cols));
      const col=n=>{if(!allowed.has(n))fail('Unreviewed projection column');return n;};
      let selected=null,exact=false,page=null,order=[],filters=[],used=false;
      const scalar=v=>primitive(v)&&v!==null;
      const api={
        select(p,o={}){if(selected||typeof p!=='string'||Object.keys(o).some(k=>k!=='count')||o.count!==undefined&&o.count!=='exact')fail('Invalid projection');selected=p.split(',').map(x=>col(x.trim()));if(!selected.length||new Set(selected).size!==selected.length)fail('Invalid columns');exact=o.count==='exact';return api;},
        eq(n,v){col(n);if(!scalar(v))fail('Invalid equality');filters.push(r=>r[n]===v);return api;},
        in(n,v){col(n);if(!Array.isArray(v)||!v.length||v.length>250||!v.every(scalar))fail('Invalid IN');const set=new Set(v);filters.push(r=>set.has(r[n]));return api;},
        order(n,{ascending=true}={}){col(n);if(!ORDERABLE.has(n)||typeof ascending!=='boolean'||order.some(([k])=>k===n))fail('Unsupported offline ordering');order.push([n,ascending]);return api;},
        range(from,to){if(page||!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<0||from>MAX_ROWS||to<from||to-from+1>500)fail('Invalid range');page={from,size:to-from+1};return api;},
        limit(size){if(page||!Number.isSafeInteger(size)||size<1||size>500)fail('Invalid limit');page={from:0,size};return api;},
        then(resolve,reject){return (async()=>{
          if(used||!selected||!page||!exact&&!filters.length)fail('Unbounded or repeated query');used=true;
          if(order.some(([n])=>!selected.includes(n))||exact&&(!order.length||!order.some(([n])=>n==='id')))fail('Missing stable ordering');
          spend(exact?2:1);
          let rows=relations[table].rows.filter(r=>filters.every(f=>f(r)));
          const total=exact?rows.length:null;
          if(order.length)rows.sort((a,b)=>{for(const [n,asc] of order){const cmp=compare(a[n],b[n],asc);if(cmp)return cmp;}return 0;});
          else if(rows.length>page.size)fail('Unordered detail lookup exceeds bound');
          return {data:rows.slice(page.from,page.from+page.size).map(r=>Object.fromEntries(selected.map(n=>[n,structuredClone(r[n])]))),count:total,error:null};
        })().then(resolve,reject);}
      };return api;
    }
  };
}
export {PROJECT,ROLE,PROTOCOL,SPEC,META_TEXT,META_IMAGES,projectionSnapshotSql,validateSnapshot,createSnapshotReader};
