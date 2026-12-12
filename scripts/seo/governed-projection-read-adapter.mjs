// Read adapter for the existing SEO projection only. All query identifiers and
// operations are allowlisted; values are parameterized. No write methods exist.
// Use only within the approved, independently checked READ ONLY transaction.
const COLUMNS = Object.freeze({
  wk_article_publication_snapshots:'id,article_id,resource_id,version_id,slug,title,excerpt,seo,author,published_at,modified_at,hero_image_url,hero_image_id,is_active,wp_status,updated_at',
  registry_artists:'id,slug,display_name,normalized_name,bio,artist_type,public_image_url,metadata,status,created_at,updated_at',
  registry_tracks:'id,slug,title,normalized_title,artwork_url,metadata,status,created_at,updated_at,duration_ms,release_id,isrc',
  registry_releases:'id,slug,title,normalized_title,release_date,artwork_url,description,metadata,status,created_at,updated_at,label_id',
  registry_release_tracks:'id,release_id,track_id,track_number,disc_number,status',
  registry_release_artists:'id,release_id,artist_id,artist_slug,artist_name_text,display_credit,is_primary,is_featured,credit_order,status',
  registry_track_artists:'id,track_id,artist_id,artist_slug,artist_name_text,display_credit,is_primary,is_featured,credit_order,status',
  registry_genres:'id,slug,name,description,metadata,status,updated_at',
  registry_labels:'id,slug,name,description,metadata,status,updated_at',
  wk_guides:'id,slug,title,excerpt,wp_status,created_at,updated_at,hero_url,metadata',
  registry_authors:'id,slug,name,bio,avatar_url,cover_url,updated_at',
  wk_chart_programs_v2:'id,series_slug,public_slug,market_slug,public_label,default_methodology_version,chart_size,updated_at',
  wk_chart_editions_v2:'id,program_id,edition_slug,edition_date,edition_label,entry_count,status,published_at,updated_at',
  registry_provider_sources:'id,entity_type,entity_id,provider,metadata,status',
  seo_content_overrides:'id,target_url,title,description,social_title,social_description,applied_at,updated_at,status',
});
const LIMIT=20000;
const MAX_QUERIES=500;
function fail(message){throw new Error('[governed-projection-read] '+message);}
const identifier = name => '"'+name+'"'; // only exact allowed identifiers are passed here
export function createProjectionReader(client, {now=()=>Date.now(),budgetMs=60000}={}) {
  let count=0;
  const started=now();
  async function run(sql,params){
    if(++count>MAX_QUERIES || now()-started>budgetMs) fail('Read budget exceeded');
    return client.query(sql,params);
  }
  return {
    get queryCount(){return count;},
    from(table){
      if(!Object.hasOwn(COLUMNS,table)) fail('Unreviewed source table: '+table);
      const allowed=new Set(COLUMNS[table].split(','));
      const column=name=>{if(!allowed.has(name))fail('Unreviewed source column: '+table+'.'+name);return identifier(name);};
      let selected=null, exact=false, page=null, order=[],filters=[],params=[];
      let executed=false;
      const param=value=>{params.push(value);return '$'+params.length;};
      const query={
        select(projection,options={}){
          if(selected || typeof projection!=='string' || options.count && options.count!=='exact')fail('Invalid projection');
          selected=projection.split(',').map(s=>s.trim());
          if(!selected.length||new Set(selected).size!==selected.length)fail('Invalid projection columns');
          selected.forEach(column);exact=options.count==='exact';return query;
        },
        eq(name,value){if(value==null||typeof value==='object')fail('Invalid equality');filters.push(column(name)+' = '+param(value));return query;},
        in(name,values){if(!Array.isArray(values)||!values.length||values.length>250||values.some(x=>x==null||typeof x==='object'))fail('Invalid bounded IN');filters.push(column(name)+' IN ('+values.map(param).join(', ')+')');return query;},
        order(name,{ascending=true}={}){column(name);if(typeof ascending!=='boolean')fail('Invalid order');order.push([name,ascending]);return query;},
        range(from,to){if(page||!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<0||to<from||from>LIMIT||to-from+1>500)fail('Invalid bounded range');page={offset:from,limit:to-from+1};return query;},
        limit(limit){if(page||!Number.isSafeInteger(limit)||limit<1||limit>500)fail('Invalid bounded limit');page={offset:0,limit};return query;},
        then(resolve,reject){
          return (async()=>{
            if(executed||!selected||!page||!filters.length&& !exact)fail('Unbounded or repeated query');executed=true;
            if(order.some(([name])=>!selected.includes(name)))fail('Order column missing from projection');
            if(exact&&!order.length)fail('Exact enumeration requires stable ordering');
            const from=' FROM public.'+identifier(table)+(filters.length?' WHERE '+filters.join(' AND '):'');
            let total=null;
            if(exact){
              const {rows}=await run('SELECT count(*)::int AS count FROM (SELECT 1'+from+' LIMIT 20001) AS bounded',params.slice());
              total=rows[0]?.count;
              if(!Number.isSafeInteger(total)||total<0||total>LIMIT)fail('Exact source count exceeds budget');
            }
            const by=order.length?' ORDER BY '+order.map(([n,a])=>column(n)+(a?' ASC NULLS LAST':' DESC NULLS FIRST')).join(', '):'';
            const outer=order.length?' ORDER BY '+order.map(([n,a])=>'q.'+column(n)+(a?' ASC NULLS LAST':' DESC NULLS FIRST')).join(', '):'';
            const values=[...params,page.limit,page.offset];
            const sql='SELECT coalesce(jsonb_agg(to_jsonb(q)'+outer+'),\'[]\'::jsonb) AS data FROM (SELECT '+selected.map(column).join(', ')+from+by+' LIMIT $'+(params.length+1)+' OFFSET $'+(params.length+2)+') AS q';
            const {rows}=await run(sql,values);
            const data=rows[0]?.data;
            if(!Array.isArray(data)||data.length>page.limit)fail('Invalid bounded query result');
            return {data,count:total,error:null};
          })().then(resolve,reject);
        }
      };
      return query;
    }
  };
}
