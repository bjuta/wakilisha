import {
  parseYouTubeKenyaOfficialExport, YOUTUBE_EXPORT_ACK, YOUTUBE_EXPORT_ENDPOINT,
} from './charts2-youtube-official-export.mjs';

// Browser preparation only. The Edge Function independently verifies the
// original bytes, digest, attestation, actor and receipt before storing it.
export async function buildYouTubeOfficialExportForm(file, period, acknowledged, observedAt) {
  if (!acknowledged) throw new Error('Confirm the official export market and week.');
  if (!file || !file.name.toLowerCase().endsWith('.csv') ||
      file.size < 1 || file.size > 4000000)
    throw new Error('Choose an official YouTube CSV under 4 MB.');
  const bytes = await file.arrayBuffer();
  try {
    const raw = new TextDecoder('utf-8', {fatal:true}).decode(bytes);
    parseYouTubeKenyaOfficialExport(raw, period, {
      endpoint:YOUTUBE_EXPORT_ENDPOINT, observed_at:observedAt,
      acknowledgement:YOUTUBE_EXPORT_ACK,
    });
  } catch {
    throw new Error('The CSV or provider week does not match the official Kenya Weekly Top Songs export. Check the unmodified file and week.');
  }
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const sha = Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,'0')).join('');
  const form = new FormData();
  form.set('source_key', 'youtube_ke');
  form.set('source_endpoint', YOUTUBE_EXPORT_ENDPOINT);
  form.set('original', new File([bytes], file.name, {type:'text/csv'}));
  form.set('target_period_key', period);
  form.set('original_sha256', sha);
  form.set('acknowledgement', YOUTUBE_EXPORT_ACK);
  return form;
}
