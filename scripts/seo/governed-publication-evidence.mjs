// Restricted aggregate publication evidence, not route membership or activation authority.
export const PUBLICATION_EVIDENCE_PROTOCOL = 'wk-seo-publication-evidence-v1';
const HEX = /^[a-f0-9]{64}$/;
const MAX_VALID_MS = 15 * 60 * 1000;
const exact = (v, keys) => v && typeof v === 'object' && !Array.isArray(v) &&
  Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v,k));
function fail(message) { throw new Error('[governed-publication-evidence] '+message); }
function micros(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(value)) fail('Invalid database evidence timestamp');
  const ms=Date.parse(value);
  if (!Number.isFinite(ms) || new Date(ms).toISOString()!==value.slice(0,23)+'Z') fail('Invalid database evidence timestamp');
  return BigInt(ms)*1000n+BigInt(value.slice(23,26));
}
export function validatePublicationEvidence(evidence, capturedAt) {
  if (!exact(evidence,['protocol','observedAt','validUntil','people','playlists','publicationActivationAuthority']) ||
      evidence.protocol!==PUBLICATION_EVIDENCE_PROTOCOL || evidence.publicationActivationAuthority!==false) fail('Untrusted restricted evidence envelope');
  for (const surface of ['people','playlists']) {
    const item=evidence[surface];
    if (!exact(item,['count','digest']) || !Number.isSafeInteger(item.count) || item.count<0 || item.count>500 || typeof item.digest!=='string' || !HEX.test(item.digest)) fail('Invalid aggregate '+surface+' fingerprint');
  }
  const observed=micros(evidence.observedAt), deadline=micros(evidence.validUntil);
  if (deadline<=observed || deadline-observed>BigInt(MAX_VALID_MS)*1000n) fail('Invalid evidence validity interval');
  if (capturedAt!==undefined) {
    const ms=Date.parse(capturedAt);
    if (!Number.isFinite(ms) || typeof capturedAt!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(capturedAt) || new Date(ms).toISOString()!==capturedAt || BigInt(ms)*1000n+999n<observed || BigInt(ms)*1000n+999n>=deadline) fail('Source capture outside restricted evidence validity');
  }
  return evidence;
}
export function restrictedSurfaceRef(evidence,surface) {
  if (!['people','playlists'].includes(surface)) return [];
  return [{authority:PUBLICATION_EVIDENCE_PROTOCOL,surface,count:evidence[surface].count,digest:evidence[surface].digest}];
}
export function assertPublicationFresh(validUntil, now=Date.now()) {
  const deadline=micros(validUntil);
  if (!Number.isSafeInteger(now) || BigInt(now)*1000n+999n>=deadline) fail('Restricted evidence expired; recapture required');
}
export function restrictedReplayDeadline(first,second) {
  // Use the earlier deadline, never extend the first snapshot with the second.
  const deadline=first.validUntil<second.validUntil?first.validUntil:second.validUntil;
  return deadline;
}
