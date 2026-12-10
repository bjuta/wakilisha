// Private, non-authoritative duplicate suggestions for Charts Studio.
// Similar titles and Artist aliases identify review work. They never merge
// Registry identities or award points.
export type ReviewObservation = {
  source_key: string;
  receipt_id: string;
  rank: number;
  title: string;
  artist: string | null;
  provider_track_id: string | null;
  reason?: string;
};

export type ReviewedArtistAlias = {
  alias_slug: string;
  alias_display_name: string | null;
  canonical_artist_id: string;
};

export type ReviewedArtist = {
  id: string;
  display_name: string;
};

export type RecordingReviewGroup = {
  key: string;
  title: string;
  reason: string;
  observations: ReviewObservation[];
};

const normalize = (text: string | null | undefined) =>
  (text ?? "").normalize("NFKD").toLocaleLowerCase("en")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");

function nearTitle(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 8 || Math.abs(a.length - b.length) > 2) return false;
  // Bounded edit distance. Long unrelated titles cannot become review leads.
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j] + 1, current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    if (Math.min(...current) > 2) return false;
    previous = current;
  }
  return previous[b.length] <= 2;
}

function artistIndex(aliases: ReviewedArtistAlias[], artists: ReviewedArtist[]) {
  const byName = new Map<string, string>();
  for (const artist of artists) {
    const name = normalize(artist.display_name);
    if (name && artist.id) byName.set(name, artist.id);
  }
  for (const alias of aliases) {
    if (!alias.canonical_artist_id) continue;
    for (const value of [alias.alias_slug, alias.alias_display_name]) {
      const name = normalize(value);
      if (name) byName.set(name, alias.canonical_artist_id);
    }
  }
  return byName;
}

function pairReason(
  first: ReviewObservation, second: ReviewObservation,
  identities: Map<string, string>,
): string | null {
  if (first.source_key === second.source_key) return null;
  const a = normalize(first.title), b = normalize(second.title);
  if (!a || !b || !nearTitle(a, b)) return null;
  const exactTitle = a === b;
  const firstArtist = normalize(first.artist);
  const secondArtist = normalize(second.artist);
  if (!firstArtist || !secondArtist) {
    return exactTitle ? "Check Missing Artist Credit" : null;
  }
  if (firstArtist === secondArtist) {
    return exactTitle ? "Same Title And Artist" : "Check Similar Titles";
  }
  const one = identities.get(firstArtist), two = identities.get(secondArtist);
  if (one && two && one === two) {
    return exactTitle ? "Known Artist Alias" : "Known Alias, Similar Titles";
  }
  // Prefix matches are suggestions only, never proof of Artist identity.
  const shorter = firstArtist.length <= secondArtist.length ? firstArtist : secondArtist;
  const longer = shorter === firstArtist ? secondArtist : firstArtist;
  if (shorter.length >= 4 && longer.startsWith(shorter) &&
      longer.length - shorter.length <= 12) {
    return exactTitle ? "Check Artist Alias" : "Check Title And Artist Alias";
  }
  return null;
}

export function suggestRecordingReviewGroups(
  rows: ReviewObservation[],
  aliases: ReviewedArtistAlias[] = [],
  artists: ReviewedArtist[] = [],
): RecordingReviewGroup[] {
  const identities = artistIndex(aliases, artists);
  const parent = rows.map((_, i) => i);
  const rank = rows.map(() => 0);
  const find = (n: number): number => {
    while (parent[n] !== n) {
      parent[n] = parent[parent[n]];
      n = parent[n];
    }
    return n;
  };
  const unite = (a: number, b: number) => {
    const x = find(a), y = find(b);
    if (x === y) return;
    if (rank[x] < rank[y]) parent[x] = y;
    else if (rank[x] > rank[y]) parent[y] = x;
    else { parent[y] = x; rank[x]++; }
  };
  const reasons = new Map<string, Set<string>>();
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      // Missing credits can be leads, but must not join known-artist groups.
      if (!normalize(rows[i].artist) || !normalize(rows[j].artist)) continue;
      const reason = pairReason(rows[i], rows[j], identities);
      if (!reason) continue;
      unite(i, j);
      const k = String(i) + ":" + String(j);
      reasons.set(k, new Set([reason]));
    }
  }
  // Attach an artist-less row only to one unambiguous known group.
  // Otherwise retain it as an individual unresolved lead.
  for (let i = 0; i < rows.length; i++) {
    if (normalize(rows[i].artist)) continue;
    const matches = new Map<number, number[]>();
    for (let j = 0; j < rows.length; j++) {
      if (!normalize(rows[j].artist) || !pairReason(rows[i], rows[j], identities)) continue;
      const root = find(j);
      matches.set(root, [...(matches.get(root) ?? []), j]);
    }
    if (matches.size !== 1) continue;
    const members = [...matches.values()][0];
    unite(i, members[0]);
    for (const j of members) {
      const k = String(Math.min(i,j)) + ":" + String(Math.max(i,j));
      reasons.set(k, new Set(["Check Missing Artist Credit"]));
    }
  }
  const groups = new Map<number, number[]>();
  rows.forEach((_, i) => {
    const root = find(i);
    groups.set(root, [...(groups.get(root) ?? []), i]);
  });
  return [...groups.values()]
    .filter(group => group.length > 1)
    .map(group => {
      const observations = group.map(i => rows[i]).sort((a, b) =>
        Number(Boolean(b.provider_track_id)) - Number(Boolean(a.provider_track_id)) ||
        a.source_key.localeCompare(b.source_key) || a.rank - b.rank,
      );
      const kinds = new Set<string>();
      for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
        const key = String(Math.min(group[i], group[j])) + ":" + String(Math.max(group[i], group[j]));
        for (const reason of reasons.get(key) ?? []) kinds.add(reason);
      }
      return {
        key: observations.map(x => x.source_key + ":" + x.receipt_id + ":" + x.rank).join("|"),
        title: observations.find(x => x.source_key === "youtube_ke")?.title ??
          observations.find(x => x.artist)?.title ?? observations[0].title,
        reason: [...kinds].sort().join("; ") || "Check Matching Recordings",
        observations,
      };
    })
    .sort((a, b) => b.observations.length - a.observations.length ||
      Math.min(...a.observations.map(x => x.rank)) -
      Math.min(...b.observations.map(x => x.rank)) ||
      a.key.localeCompare(b.key));
}


// Review priority only. Never used by the scorer, persistence or freeze.
export type ReviewCoverage = {
  source_key: string; receipt_id: string; source_weight_points: number; expected_depth: number; observed_at?:string;
};
export type SavedReviewRecording = {
  recording_id: string; title: string; artist: string;
  score_units: number; source_keys: string[];
  rejected_appearances?: (ReviewObservation & {observed_at?:string})[];
};
export type RecordingReviewLead = {
  key: string; title: string; reason: string; observations: ReviewObservation[];
  recording_id: string | null; confirmed_units: number; additional_units: number | null;
  possible_existing: boolean;
};
const observationKey = (row: ReviewObservation) => row.receipt_id + ":" + row.rank;

export function reviewPriorityUnits(rows: ReviewObservation[], coverage: ReviewCoverage[], excluded: string[] = []): number | null {
  const best = new Map<string, number>();
  for (const row of rows) {
    if (excluded.includes(row.source_key)) continue;
    const source = coverage.find(c => c.source_key === row.source_key && c.receipt_id === row.receipt_id);
    if (!source || ![100, 200].includes(source.expected_depth) ||
        !Number.isSafeInteger(source.source_weight_points) || source.source_weight_points <= 0 ||
        !Number.isSafeInteger(row.rank) || row.rank < 1 || row.rank > source.expected_depth) return null;
    const units = source.source_weight_points * (200 / source.expected_depth) * (source.expected_depth - row.rank + 1);
    best.set(row.source_key, Math.max(best.get(row.source_key) ?? 0, units));
  }
  return [...best.values()].reduce((sum, units) => sum + units, 0);
}

// Rejections are scoped to one saved recording and exact reviewed source evidence.
// A new label, ID or source is new review work. Never suppress a different recording.
export function recordingSplitActive(requested:boolean,removedCount:number):boolean {
  return requested && removedCount>0;
}

// The explicit review declaration authorizes this factual, generated audit note.
// Exact receipt coordinates and the reviewed reference URL are stored separately.
export function recordingReviewDecisionNote(note:string,routine:boolean,appearanceCount:number):string {
  const supplied=note.trim();
  if(!routine||supplied.length>=40)return supplied;
  const generated="Reviewer confirmed the selected source appearances represent the same recording and reviewed the supplied recording evidence and field evidence. Selected appearances: "+appearanceCount+".";
  return supplied?generated+" Reviewer note: "+supplied:generated;
}

export function rejectedAppearanceMatches(row:ReviewObservation, previous:ReviewObservation & {observed_at?:string}, coverage:ReviewCoverage[]):boolean {
  if(row.source_key!==previous.source_key||row.title!==previous.title||row.artist!==previous.artist||row.provider_track_id!==previous.provider_track_id)return false;
  if(row.receipt_id===previous.receipt_id)return row.rank===previous.rank;
  if(!row.provider_track_id&&(!row.title.trim()||!row.artist?.trim()))return false;
  const current=coverage.find(c=>c.source_key===row.source_key&&c.receipt_id===row.receipt_id);
  const before=Date.parse(previous.observed_at??''),after=Date.parse(current?.observed_at??'');
  return Number.isFinite(before)&&Number.isFinite(after)&&before<after;
}

export function buildRecordingReviewWorklist(
  rows: ReviewObservation[], groups: RecordingReviewGroup[], saved: SavedReviewRecording[],
  coverage: ReviewCoverage[], aliases: ReviewedArtistAlias[] = [], artists: ReviewedArtist[] = [],
): RecordingReviewLead[] {
  const identities = artistIndex(aliases, artists);
  const leads: RecordingReviewLead[] = [];
  const possibleExisting = new Set<string>();
  for (const record of saved) {
    if (!normalize(record.title) || !normalize(record.artist)) continue;
    const anchor: ReviewObservation = { source_key: "", receipt_id: "", rank: 1,
      title: record.title, artist: record.artist, provider_track_id: null };
    const matching = rows.filter(row => !record.source_keys.includes(row.source_key) &&
      pairReason(anchor, row, identities) &&
      !(record.rejected_appearances??[]).some(a=>rejectedAppearanceMatches(row,a,coverage)));
    if (!matching.length) continue;
    matching.forEach(row => possibleExisting.add(observationKey(row)));
    leads.push({key: "saved:" + record.recording_id, title: record.title,
      reason: "Possible additions to a saved recording", observations: matching,
      recording_id: record.recording_id, confirmed_units: record.score_units,
      additional_units: reviewPriorityUnits(matching, coverage, record.source_keys), possible_existing: false});
  }
  const grouped = new Set<string>();
  const newLead = (key: string, title: string, reason: string, observations: ReviewObservation[]) => {
    leads.push({key, title, reason, observations, recording_id: null, confirmed_units: 0,
      additional_units: reviewPriorityUnits(observations, coverage),
      possible_existing: observations.some(row => possibleExisting.has(observationKey(row)))});
  };
  for (const group of groups) {
    group.observations.forEach(row => grouped.add(observationKey(row)));
    newLead("group:" + group.key, group.title, group.reason, group.observations);
  }
  for (const row of rows) {
    if (!grouped.has(observationKey(row))) newLead("single:" + observationKey(row), row.title,
      "Check this source appearance", [row]);
  }
  const priority = (lead: RecordingReviewLead) => lead.additional_units === null ? -1 :
    lead.confirmed_units + lead.additional_units;
  return leads.sort((a,b) => priority(b) - priority(a) ||
    Number(Boolean(b.recording_id)) - Number(Boolean(a.recording_id)) || a.key.localeCompare(b.key));
}


// Imported catalogue metadata is reviewer-supplied evidence, never a receipt or identity decision.
export type ImportedAppleSong = {
  id: string; title: string; artist: string; release: string;
  durationMs: number; releaseDate: string;
};
export function parseAppleReviewImport(raw: string): Record<string, ImportedAppleSong> {
  if (raw.length > 1000000) throw new Error("Apple evidence file is too large.");
  const body = JSON.parse(raw);
  if (!body || !Array.isArray(body.results) || body.results.length < 1 || body.results.length > 200 ||
      body.resultCount !== body.results.length) throw new Error("Choose an Apple lookup JSON file with 1–200 results.");
  const songs: Record<string, ImportedAppleSong> = {};
  const text = (value: unknown): value is string => typeof value === "string" && !!value.trim() && value.length <= 300;
  for (const row of body.results) {
    if (!row || row.kind !== "song" || row.country !== "KEN" ||
        !Number.isSafeInteger(row.trackId) || !/^[0-9]{6,20}$/.test(String(row.trackId)) ||
        !text(row.trackName) || !text(row.artistName) || !text(row.collectionName) ||
        !Number.isSafeInteger(row.trackTimeMillis) || row.trackTimeMillis < 1 || row.trackTimeMillis > 3600000 ||
        typeof row.releaseDate !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(row.releaseDate) ||
        !Number.isFinite(Date.parse(row.releaseDate)) ||
        new Date(row.releaseDate).toISOString().slice(0,10) !== row.releaseDate.slice(0,10)) {
      throw new Error("Apple evidence contains an invalid or non-Kenyan song result.");
    }
    const id = String(row.trackId);
    if (songs[id]) throw new Error("Apple evidence contains a duplicate song ID.");
    songs[id] = {id, title:row.trackName.trim(), artist:row.artistName.trim(),
      release:row.collectionName.trim(), durationMs:row.trackTimeMillis, releaseDate:row.releaseDate.slice(0,10)};
  }
  return songs;
}

export function matchImportedAppleSong(songs: Record<string, ImportedAppleSong>, row: ReviewObservation,
  draftTitle: string, draftArtist: string): ImportedAppleSong | null {
  if (row.source_key !== "apple_ke" || !row.provider_track_id) return null;
  const song = songs[row.provider_track_id];
  if (!song || song.id !== row.provider_track_id || normalize(song.title) !== normalize(row.title) ||
      (row.artist && normalize(song.artist) !== normalize(row.artist)) ||
      (draftTitle && normalize(draftTitle) !== normalize(song.title)) ||
      (draftArtist && normalize(draftArtist) !== normalize(song.artist))) return null;
  return song;
}

// Draft-only batch review. The server still owns every determination and score.
export const APPLE_BATCH_LIMIT = 10;
export type BatchCoverage = ReviewCoverage & { original_sha256: string };
export type AppleBatchCard = { song: ImportedAppleSong; rows: ReviewObservation[]; hold: string | null; units: number | null };
export type AppleBatchSelection = { id: string; rowKeys: string[]; reuse: boolean };
// Be stricter than the suggestion matcher: preserve punctuation and version labels.
const batchLabel = (s: string | null | undefined) => (s ?? '').normalize('NFC')
  .replace(/[‘’]/g, "'").trim().replace(/\s+/g,' ').toLocaleLowerCase('en');
export function buildAppleBatchCards(
  songs: Record<string, ImportedAppleSong>, rows: ReviewObservation[], conflicts: ReviewObservation[],
  leads: RecordingReviewLead[], saved: {title:string;artist:string}[], coverage: BatchCoverage[],
): AppleBatchCard[] {
  const result: AppleBatchCard[] = [];
  for (const song of Object.values(songs)) {
    const anchors = rows.filter(r=>r.source_key==='apple_ke'&&r.provider_track_id===song.id);
    const conflict = conflicts.some(r=>r.source_key==='apple_ke'&&r.provider_track_id===song.id);
    if (!anchors.length && !conflict) continue; // Already saved or outside current receipts.
    const anchor = anchors[0];
    const exact = (r:ReviewObservation) => batchLabel(r.title)===batchLabel(song.title) &&
      batchLabel(r.artist)===batchLabel(song.artist);
    const possible = anchor ? leads.filter(l=>l.observations.some(r=>observationKey(r)===observationKey(anchor))) : [];
    const matching = rows.filter(r=>r.source_key!=='apple_ke'&&exact(r));
    const related = possible.flatMap(l=>l.observations);
    const candidates = anchor ? [anchor,...matching] : [];
    let hold: string | null = null;
    if (anchors.length!==1 || conflict || !anchor) hold='Apple appearance is missing, ambiguous or in conflict.';
    else if (!matchImportedAppleSong(songs,anchor,song.title,song.artist) || batchLabel(anchor.title)!==batchLabel(song.title) ||
      (!!anchor.artist && batchLabel(anchor.artist)!==batchLabel(song.artist)))
      hold='The imported title or artist differs from the captured appearance.';
    else if (possible.some(l=>l.recording_id||l.possible_existing) || saved.some(r=>normalize(r.title)===normalize(song.title)))
      hold='Check an existing recording in individual review.';
    else if (Object.values(songs).some(s=>s.id!==song.id && normalize(s.title)===normalize(song.title)) ||
      rows.some(r=>r.source_key==='apple_ke'&&r.provider_track_id!==song.id&&normalize(r.title)===normalize(song.title)))
      hold='More than one Apple song has this title. Check the versions individually.';
    else if (related.some(r=>observationKey(r)!==observationKey(anchor)&&!exact(r)) ||
      rows.some(r=>r.source_key!=='apple_ke'&&normalize(r.title)===normalize(song.title)&&!exact(r)) ||
      conflicts.some(r=>normalize(r.title)===normalize(song.title)))
      hold='A possible match has different or missing labels. Check it individually.';
    else if (new Set(candidates.map(r=>r.source_key)).size!==candidates.length)
      hold='Multiple appearances from one source need individual review.';
    else if (candidates.some(r=>!coverage.some(c=>c.source_key===r.source_key&&c.receipt_id===r.receipt_id&&/^[a-f0-9]{64}$/.test(c.original_sha256))) ||
      reviewPriorityUnits(candidates,coverage)===null) hold='The current source evidence is incomplete.';
    result.push({song,rows:candidates,hold,units:hold?null:reviewPriorityUnits(candidates,coverage)});
  }
  return result.sort((a,b)=>(b.units??-1)-(a.units??-1)||a.song.id.localeCompare(b.song.id));
}

export function appleBatchEvidenceNote(s:ImportedAppleSong,rows:ReviewObservation[]):string {
  return 'Reviewer-imported Apple Kenya lookup metadata for exact captured song ID '+s.id+': '+s.title+' by '+s.artist+'; release '+s.release+', date '+s.releaseDate+', duration '+s.durationMs+' milliseconds. Catalogue metadata corroborates identity, not historical chart position. Selected appearances: '+rows.map(r=>r.source_key+' #'+r.rank).join(', ')+'.';
}

export function buildAppleBatchChanges(cards: AppleBatchCard[], selections: AppleBatchSelection[], coverage: BatchCoverage[]) {
  if (!selections.length || selections.length>APPLE_BATCH_LIMIT) throw new Error('Choose 1–10 reviewed recordings.');
  const usedIds=new Set<string>(), usedRows=new Set<string>(), usedProvider=new Set<string>();
  return selections.map(selection=>{
    const card=cards.find(c=>c.song.id===selection.id);
    if (!card || card.hold || usedIds.has(selection.id)) throw new Error('A selected recording needs individual review.');
    usedIds.add(selection.id);
    const keys=new Set(selection.rowKeys);
    const rows=card.rows.filter(r=>keys.has(observationKey(r)));
    if (rows.length!==keys.size || keys.size!==selection.rowKeys.length ||
      !rows.some(r=>r.source_key==='apple_ke'&&r.provider_track_id===card.song.id) ||
      new Set(rows.map(r=>r.source_key)).size!==rows.length || reviewPriorityUnits(rows,coverage)===null)
      throw new Error('Check the selected source appearances.');
    const appearances=rows.map(r=>{
      const key=observationKey(r), provider=r.source_key+':'+r.provider_track_id;
      const source=coverage.find(c=>c.source_key===r.source_key&&c.receipt_id===r.receipt_id);
      if (!source || !/^[a-f0-9]{64}$/.test(source.original_sha256) || usedRows.has(key) ||
        (r.provider_track_id && usedProvider.has(provider))) throw new Error('Selected recordings share or lack source evidence.');
      usedRows.add(key); if(r.provider_track_id)usedProvider.add(provider);
      return {receipt_id:r.receipt_id,original_sha256:source.original_sha256,rank:r.rank,reuse:selection.reuse&&!!r.provider_track_id};
    });
    const s=card.song;
    const url='https://itunes.apple.com/lookup?id='+s.id+'&country=ke';
    const note=appleBatchEvidenceNote(s,rows);
    const reference={kind:'reviewed_reference',url,note};
    const fields:[string,string|number][]=[['title',s.title],['artist_display',s.artist],['release_title',s.release],['duration_ms',s.durationMs],['release_date',s.releaseDate]];
    const assertions=fields.map(([field,value])=>{
      const observed=rows.find(r=>(field==='title'&&r.title===value)||(field==='artist_display'&&r.artist===value));
      const appearance=observed&&appearances.find(a=>a.receipt_id===observed.receipt_id&&a.rank===observed.rank);
      return {field,value,evidence:appearance?{kind:'receipt_observation',receipt_id:appearance.receipt_id,rank:appearance.rank,original_sha256:appearance.original_sha256}:reference};
    });
    return {recording_id:null,expected_event_id:null,canonical_track_id:null,state:'confirmed',appearances,assertions,review_note:note,evidence_url:url};
  });
}

// One worklist for receipt-backed and optionally Apple-enriched review drafts.
export type UnifiedBatchCard = {
  id:string; title:string; artist:string; apple:ImportedAppleSong|null;
  rows:ReviewObservation[]; hold:string|null; units:number|null;
};
export type UnifiedBatchSelection = AppleBatchSelection & { evidenceUrl:string; note:string };
export function buildUnifiedBatchCards(
  songs:Record<string,ImportedAppleSong>, rows:ReviewObservation[], conflicts:ReviewObservation[],
  leads:RecordingReviewLead[], saved:{title:string;artist:string}[], coverage:BatchCoverage[],
):UnifiedBatchCard[] {
  const appleCards=buildAppleBatchCards(songs,rows,conflicts,leads,saved,coverage);
  const cards:UnifiedBatchCard[]=appleCards.map(c=>({id:'apple:'+c.song.id,title:c.song.title,
    artist:c.song.artist,apple:c.song,rows:c.rows,hold:c.hold,units:c.units}));
  const importedTitles=new Set(appleCards.map(c=>normalize(c.song.title)));
  const occupied=new Set(appleCards.flatMap(c=>c.rows.map(observationKey)));
  const liveKeys=new Set(rows.map(observationKey));
  const newLeads=leads.filter(l=>!l.recording_id);
  const counts=new Map<string,number>();
  for(const l of newLeads) for(const r of l.observations) {
    const key=observationKey(r);counts.set(key,(counts.get(key)??0)+1);
  }
  for(const lead of newLeads) {
    const observations=lead.observations;
    if(!observations.length || observations.some(r=>occupied.has(observationKey(r)) || importedTitles.has(normalize(r.title)))) continue;
    const anchor=observations.find(r=>r.title.trim()&&r.artist?.trim())??observations[0];
    const relatedTitle=normalize(anchor.title);
    const exact=(r:ReviewObservation)=>batchLabel(r.title)===batchLabel(anchor.title)&&
      !!r.artist&&batchLabel(r.artist)===batchLabel(anchor.artist);
    const keys=new Set(observations.map(observationKey));
    let hold:string|null=null;
    if(!anchor.artist?.trim()||!anchor.title.trim()) hold='Missing title or artist credit. Use individual review or import exact Apple evidence.';
    else if(lead.possible_existing||saved.some(r=>normalize(r.title)===relatedTitle)) hold='Possible existing recording. Use individual review.';
    else if(observations.some(r=>!liveKeys.has(observationKey(r))||!exact(r)||(counts.get(observationKey(r))??0)>1)||
      rows.some(r=>normalize(r.title)===relatedTitle&&!keys.has(observationKey(r)))||
      conflicts.some(r=>normalize(r.title)===relatedTitle)) hold='Different, overlapping or incomplete labels need individual review.';
    else if(new Set(observations.map(r=>r.source_key)).size!==observations.length) hold='Multiple appearances from one source need individual review.';
    else if(observations.some(r=>!coverage.some(c=>c.source_key===r.source_key&&c.receipt_id===r.receipt_id&&/^[a-f0-9]{64}$/.test(c.original_sha256)))||
      reviewPriorityUnits(observations,coverage)===null) hold='The current source evidence is incomplete.';
    cards.push({id:'receipt:'+lead.key,title:anchor.title,artist:anchor.artist??'',apple:null,
      rows:[anchor,...observations.filter(r=>observationKey(r)!==observationKey(anchor))],hold,
      units:hold?null:reviewPriorityUnits(observations,coverage)});
  }
  return cards.sort((a,b)=>(b.units??-1)-(a.units??-1)||a.id.localeCompare(b.id));
}
export function unifiedBatchEvidenceNote(card:UnifiedBatchCard,rows:ReviewObservation[]):string {
  if(card.apple)return appleBatchEvidenceNote(card.apple,rows);
  return 'Captured recording labels: '+card.title+' by '+card.artist+'. Selected appearances: '+
    rows.map(r=>r.source_key+' #'+r.rank).join(', ')+'. Title and artist are supported by exact receipt evidence. Independent recording evidence is supplied for reviewer confirmation; other metadata is not asserted.';
}
export function validBatchEvidenceUrl(url:string):boolean {
  return url.length<=2000&&/^https:\/\/[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z]{2,}([/?#][^\s@]*)?$/.test(url);
}
export function buildUnifiedBatchChanges(cards:UnifiedBatchCard[], selections:UnifiedBatchSelection[], coverage:BatchCoverage[]) {
  if(!selections.length||selections.length>APPLE_BATCH_LIMIT)throw new Error('Choose 1–10 reviewed recordings.');
  const usedIds=new Set<string>(),usedRows=new Set<string>(),usedProvider=new Set<string>();
  return selections.map(selection=>{
    const card=cards.find(c=>c.id===selection.id);
    if(!card||card.hold||usedIds.has(card.id))throw new Error('A selected recording needs individual review.');
    usedIds.add(card.id);
    const keys=new Set(selection.rowKeys),rows=card.rows.filter(r=>keys.has(observationKey(r)));
    if(!rows.length||rows.length!==keys.size||keys.size!==selection.rowKeys.length||
      new Set(rows.map(r=>r.source_key)).size!==rows.length||reviewPriorityUnits(rows,coverage)===null)
      throw new Error('Check the selected source appearances.');
    for(const r of rows){
      const k=observationKey(r),p=r.source_key+':'+r.provider_track_id;
      if(usedRows.has(k)||(r.provider_track_id&&usedProvider.has(p)))throw new Error('Selected recordings share source evidence.');
      usedRows.add(k);if(r.provider_track_id)usedProvider.add(p);
    }
    if(card.apple)return buildAppleBatchChanges([{song:card.apple,rows:card.rows,hold:card.hold,units:card.units}],
      [{...selection,id:card.apple.id}],coverage)[0];
    const anchor=card.rows[0];
    if(!keys.has(observationKey(anchor))||anchor.title!==card.title||anchor.artist!==card.artist||!card.artist||
      rows.some(r=>batchLabel(r.title)!==batchLabel(card.title)||batchLabel(r.artist)!==batchLabel(card.artist)))
      throw new Error('Keep the receipt supporting the title and artist.');
    const url=selection.evidenceUrl.trim(),note=selection.note.trim();
    if(!validBatchEvidenceUrl(url)||note.length<40||note.length>2000)throw new Error('Supply independent recording evidence and a decision note.');
    const appearances=rows.map(r=>{
      const source=coverage.find(c=>c.source_key===r.source_key&&c.receipt_id===r.receipt_id);
      if(!source||!/^[a-f0-9]{64}$/.test(source.original_sha256))throw new Error('Missing source receipt.');
      return {receipt_id:r.receipt_id,original_sha256:source.original_sha256,rank:r.rank,reuse:selection.reuse&&!!r.provider_track_id};
    });
    const receipt=appearances.find(a=>a.receipt_id===anchor.receipt_id&&a.rank===anchor.rank)!;
    const evidence={kind:'receipt_observation',receipt_id:receipt.receipt_id,rank:receipt.rank,original_sha256:receipt.original_sha256};
    return {recording_id:null,expected_event_id:null,canonical_track_id:null,state:'confirmed',appearances,
      assertions:[{field:'title',value:card.title,evidence},{field:'artist_display',value:card.artist,evidence}],review_note:note,evidence_url:url};
  });
}

// A URL is a review lead, never a verified identity or new receipt.
export function capturedRecordingEvidenceUrl(row:Pick<ReviewObservation,'source_key'|'provider_track_id'>):string|null {
  const id=row.provider_track_id;
  if(typeof id!=='string'||id.trim()!==id)return null;
  if(row.source_key==='youtube_ke'&&/^[A-Za-z0-9_-]{11}$/.test(id))
    return 'https://www.youtube.com/watch?v='+id;
  if(row.source_key==='apple_ke'&&/^[1-9][0-9]{5,19}$/.test(id))
    return 'https://itunes.apple.com/lookup?id='+id+'&country=ke';
  // The legacy Audiomack parser sometimes retains an exact artist/song path
  // as its ID. Numeric embedded song IDs cannot be converted to that path.
  if(row.source_key==='audiomack_ke'&&/^[A-Za-z0-9_-]+\/song\/[A-Za-z0-9_-]+$/.test(id)&&id.length<=180)
    return 'https://audiomack.com/'+id;
  return null;
}

// Second-pass discovery only. Compare anchors, never transitively merge groups.
// The existing review and save authority remains unchanged.
export type CrossSourceSaved = SavedReviewRecording & {
  labels?: Pick<ReviewObservation,'title'|'artist'>[];
  reviewed_appearances?: (ReviewObservation & {observed_at?:string})[];
};
// Positive association memory uses only active, previously reviewed receipt appearances.
// Exact labels without an ID are a suggestion, never a binding or a score.
export function rememberedAppearanceReason(
  row:ReviewObservation, previous:ReviewObservation & {observed_at?:string}, coverage:ReviewCoverage[],
):string|null {
  if(row.source_key!==previous.source_key||row.receipt_id===previous.receipt_id) return null;
  const current=coverage.find(c=>c.source_key===row.source_key&&c.receipt_id===row.receipt_id);
  const before=Date.parse(previous.observed_at??''), after=Date.parse(current?.observed_at??'');
  if(!Number.isFinite(before)||!Number.isFinite(after)||before>=after)return null;
  const exactLabels=row.title===previous.title&&row.artist===previous.artist;
  if(row.provider_track_id&&previous.provider_track_id===row.provider_track_id)
    return exactLabels?'Previously reviewed provider ID; reconfirm':'Previously reviewed provider ID; source labels changed';
  if(!row.provider_track_id&&!previous.provider_track_id&&row.title.trim()&&row.artist?.trim()&&exactLabels)
    return 'Previously reviewed source labels; reconfirm without a provider ID';
  return null;
}
const reviewCredits=(s:string|null|undefined)=>new Set((s??'').normalize('NFKD').toLocaleLowerCase('en')
  .split(/\s+(?:and|x|feat\.?|ft\.?|featuring|with)\s+|[&,;+]/i).map(normalize).filter(Boolean));
function reviewDistance(a:string,b:string):number {
  if(a===b)return 0;
  const prevprev:number[][]=[Array.from({length:b.length+1},(_,j)=>j)];
  for(let i=1;i<=a.length;i++){
    const prev=prevprev[i-1],cur=[i];
    for(let j=1;j<=b.length;j++){
      let n=Math.min(prev[j]+1,cur[j-1]+1,prev[j-1]+Number(a[i-1]!==b[j-1]));
      if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])n=Math.min(n,prevprev[i-2][j-2]+1);
      cur.push(n);
    }
    prevprev.push(cur);
  }
  return prevprev[a.length][b.length];
}
function reviewNear(a:string,b:string):boolean {
  const len=Math.min(a.length,b.length),limit=len>=18?3:len>=10?2:len>=5?1:0;
  return !!a&&!!b&&a.length<=300&&b.length<=300&&Math.abs(a.length-b.length)<=limit&&reviewDistance(a,b)<=limit;
}
function reviewBaseTitle(s:string):string {
  // Qualifiers remain visible in the actual title. Stripping them is only a lead.
  return normalize(s.replace(/\s*[([]\s*(?:feat\.?|ft\.?|featuring|live|remix|acoustic|radio edit|version|deluxe|sped up|slowed|instrumental|official video|official audio)\b[^\])]*[\])]/gi,'')
    .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i,''));
}
function reviewPairReason(a:Pick<ReviewObservation,'title'|'artist'>,b:Pick<ReviewObservation,'title'|'artist'>,identities:Map<string,string>):string|null {
  const at=normalize(a.title),bt=normalize(b.title),aa=normalize(a.artist),ba=normalize(b.artist);
  if(!at||!bt)return null;
  const exact=at===bt,ab=reviewBaseTitle(a.title),bb=reviewBaseTitle(b.title);
  const qualifier=!exact&&!!ab&&ab===bb;
  const close=exact||qualifier||reviewNear(at,bt);
  if(!close)return null;
  const ac=reviewCredits(a.artist),bc=reviewCredits(b.artist);
  const creditOverlap=[...ac].some(x=>bc.has(x)||[...bc].some(y=>identities.has(x)&&identities.get(x)===identities.get(y)));
  const sameArtist=!!aa&&!!ba&&(aa===ba||(identities.has(aa)&&identities.get(aa)===identities.get(ba)));
  const prefix=!!aa&&!!ba&&Math.min(aa.length,ba.length)>=4&&Math.abs(aa.length-ba.length)<=12&&(aa.startsWith(ba)||ba.startsWith(aa));
  const fuzzyArtist=!!aa&&!!ba&&reviewNear(aa,ba);
  if(!aa||!ba)return exact?'Same title; missing artist credit':qualifier?'Possible title qualifier; missing artist credit':null;
  if(sameArtist||creditOverlap||prefix||fuzzyArtist){
    if(qualifier)return 'Check featured credit or recording version';
    if(!exact)return 'Similar titles; compare recording';
    return sameArtist?'Same title and artist':creditOverlap?'Overlapping or reordered artist credits':'Check artist spelling or alias';
  }
  // Never silently equate different artists, even for an identical title.
  return exact&&at.length>=4?'Same title; different artist credits':null;
}
export function discoverCrossSourceReviewLeads(rows:ReviewObservation[],saved:CrossSourceSaved[],coverage:ReviewCoverage[],aliases:ReviewedArtistAlias[]=[],artists:ReviewedArtist[]=[]):RecordingReviewLead[] {
  const identities=artistIndex(aliases,artists),leads:RecordingReviewLead[]=[];
  const possibleExisting=new Set<string>(),seen=new Set<string>();
  for(const record of saved){
    const anchors=[{title:record.title,artist:record.artist},...(record.labels??[])];
    const matching:ReviewObservation[]=[],reasons=new Set<string>();
    for(const row of rows){
      if((record.rejected_appearances??[]).some(a=>rejectedAppearanceMatches(row,a,coverage)))continue;
      const remembered=(record.reviewed_appearances??[]).map(a=>rememberedAppearanceReason(row,a,coverage)).find(Boolean);
      const why=remembered??anchors.map(a=>reviewPairReason(a,row,identities)).find(Boolean);
      if(!why)continue;
      possibleExisting.add(observationKey(row));
      if(record.source_keys.includes(row.source_key)){
        if(!remembered)continue;
        reasons.add('Source already counted; check competing positions');
      }
      matching.push(row);reasons.add(why);
    }
    if(matching.length)leads.push({key:'cross:saved:'+record.recording_id,title:record.title,
      reason:[...reasons].sort().join('; '),observations:matching,recording_id:record.recording_id,
      confirmed_units:record.score_units,additional_units:reviewPriorityUnits(matching,coverage,record.source_keys),possible_existing:false});
  }
  // Every pair is directly compared across source boundaries, regardless of rank.
  // Overlapping proposals remain separate, and never qualify for automatic bulk approval.
  const ordered=[...rows].sort((a,b)=>Number(!!b.artist)-Number(!!a.artist)||
    (reviewPriorityUnits([b],coverage)??-1)-(reviewPriorityUnits([a],coverage)??-1)||observationKey(a).localeCompare(observationKey(b)));
  for(const anchor of ordered){
    if(!anchor.artist||possibleExisting.has(observationKey(anchor)))continue;
    const matching:ReviewObservation[]=[],reasons=new Set<string>();
    for(const row of ordered){
      if(row.source_key===anchor.source_key||possibleExisting.has(observationKey(row)))continue;
      const why=reviewPairReason(anchor,row,identities);
      if(why){matching.push(row);reasons.add(why);}
    }
    if(!matching.length)continue;
    const observations=[anchor,...matching];
    const key=observations.map(observationKey).sort().join('|');
    if(seen.has(key))continue;seen.add(key);
    leads.push({key:'cross:new:'+key,title:anchor.title,reason:[...reasons].sort().join('; '),observations,
      recording_id:null,confirmed_units:0,additional_units:reviewPriorityUnits(observations,coverage),possible_existing:false});
  }
  return leads.sort((a,b)=>((b.additional_units??-20001)+b.confirmed_units)-((a.additional_units??-20001)+a.confirmed_units)||
    Number(!!b.recording_id)-Number(!!a.recording_id)||a.key.localeCompare(b.key));
}
// Saved identities are compared for human review only. No scoring writes here.
export function discoverSavedRecordingPairs(saved:CrossSourceSaved[],aliases:ReviewedArtistAlias[]=[],artists:ReviewedArtist[]=[]) {
  const identities=artistIndex(aliases,artists);
  const pairs:{first:string;second:string;reason:string}[]=[];
  for(let i=0;i<saved.length;i++)for(let j=i+1;j<saved.length;j++){
    const a=saved[i],b=saved[j];
    const aa=[{title:a.title,artist:a.artist},...(a.labels??[])];
    const bb=[{title:b.title,artist:b.artist},...(b.labels??[])];
    const reason=aa.flatMap(x=>bb.map(y=>reviewPairReason(x,y,identities))).find(Boolean);
    if(reason)pairs.push({first:a.recording_id,second:b.recording_id,reason});
  }
  return pairs;
}
type ConsolidationAppearance={receipt_id:string;original_sha256:string;rank:number;reuse:boolean;provider_track_id:string|null};
type ConsolidationAssertion={field:string;value:string|number|{name:string;role:string};evidence:unknown;status?:string};
type ConsolidationRecording={id:string;recording_id:string;state:string;canonical_track_id:string|null;appearances:ConsolidationAppearance[];assertions:ConsolidationAssertion[]};
export function buildRecordingConsolidation(keep:ConsolidationRecording,other:ConsolidationRecording,url:string,note:string){
  url=url.trim();note=note.trim();
  if(keep.recording_id===other.recording_id||keep.state!=='confirmed'||other.state!=='confirmed')throw new Error('Choose two different saved recordings.');
  // Registry association transfer and contradictory versions require individual governed review.
  if(other.canonical_track_id&&other.canonical_track_id!==keep.canonical_track_id)throw new Error('Keep the Registry-associated recording, or resolve the Registry conflict first.');
  if(!validBatchEvidenceUrl(url)||note.length<40||note.length>2000)throw new Error('Provide an evidence link and a decision note of 40 to 2,000 characters.');
  const rows=[...keep.appearances,...other.appearances];
  if(!rows.length||rows.length>600||new Set(rows.map(r=>r.receipt_id)).size!==rows.length)throw new Error('These recordings share a source receipt. Review the competing positions before combining them.');
  const assertions=keep.assertions.map(({field,value,evidence})=>({field,value,evidence}));
  for(const {field,value,evidence} of other.assertions){
    const same=assertions.filter(a=>a.field===field);
    if(field==='credit'){
      if(typeof value!=='object')throw new Error('Check the saved artist credit.');
      const matching=same.filter(a=>typeof a.value==='object'&&a.value.name===value.name);
      if(matching.some(a=>typeof a.value==='object'&&a.value.role!==value.role))throw new Error('Review the conflicting artist roles first.');
      if(!matching.length)assertions.push({field,value,evidence});
    }else if(!same.length)assertions.push({field,value,evidence});
    else if(field!=='title'&&field!=='artist_display'&&same.some(a=>JSON.stringify(a.value)!==JSON.stringify(value)))throw new Error('Review the conflicting '+field+' values first.');
  }
  if(assertions.length>40)throw new Error('Too many saved fields. Review the metadata first.');
  const review_note=note,evidence_url=url;
  return [{recording_id:keep.recording_id,expected_event_id:keep.id,canonical_track_id:keep.canonical_track_id,state:'confirmed',
    appearances:rows.map(({receipt_id,original_sha256,rank,reuse,provider_track_id})=>({receipt_id,original_sha256,rank,reuse:reuse&&!!provider_track_id})),assertions,review_note,evidence_url},
    {recording_id:other.recording_id,expected_event_id:other.id,canonical_track_id:null,state:'revoked',appearances:[],assertions:[],review_note,evidence_url}];
}
