import fs from 'node:fs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const [repo,capture,fixture]=process.argv.slice(2);
const {buildCanonicalTrackRoutes}=await import(pathToFileURL(repo+'/supabase/functions/_shared/public-music-route.ts').href);
const s=JSON.parse(fs.readFileSync(capture,'utf8'));
const f=JSON.parse(fs.readFileSync(fixture,'utf8'));
const m=buildCanonicalTrackRoutes(s.tracks,s.credits);
for(const c of f.tracks){const a=m.get(c.id);assert(a,c.id);assert.equal(`/tracks/${a.slug}/${a.semanticSlug}`,c.old_path);}
for(const old of f.credits){const now=s.credits.find(c=>c.id===old.id);assert(now);for(const [k,v] of Object.entries(old)){if(k==='credit_order'||k==='artist_id')continue;assert.deepEqual(now[k],v,`${old.id}:${k}`);}if(old.artist_id)assert.equal(now.artist_id,old.artist_id);else assert(now.artist_id);const spec=f.tracks.find(c=>c.id===old.track_id);assert.equal(now.credit_order,spec.order[old.artist_slug]);}
assert.equal(s.credits.filter(c=>f.tracks.some(t=>t.id===c.track_id)).length,f.credits.length);
console.log('ACTUAL_TYPESCRIPT_ROUTE_PROJECTION=PASS_6_OF_6');
