import {parseMdundoKenya} from './charts2-source-parsers.mjs';
export const MDUndo_ENDPOINT='https://play.mdundo.com/top-charts/ke';
export const MDUndo_MODE='mdundo_page_upload';
export const MDUndo_PARSER='charts2-mdundo-page-upload-v1';
export const MDUndo_ACK='I confirm this is the unmodified Mdundo Kenya Top Songs page captured at the stated time.';
export function validateMdundoUpload(raw, capturedAt, now=Date.now()) {
  if(typeof capturedAt!=='string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(capturedAt) ||
     !Number.isFinite(Date.parse(capturedAt)) || new Date(capturedAt).toISOString()!==capturedAt ||
     Date.parse(capturedAt)>now || now-Date.parse(capturedAt)>86400000)
    throw new Error('Use the actual capture time within the last 24 hours.');
  const parsed=parseMdundoKenya(raw);
  if(parsed.observed_depth<98 || parsed.observed_depth>100 ||
     parsed.rows.some(r=>!r.title||!r.artist))
    throw new Error('The original page must contain 98–100 contiguous Kenya chart positions with titles and artists.');
  return parsed;
}
export async function buildMdundoPageForm(file,capturedAt,ack,now=Date.now()) {
  if(!ack) throw new Error('Confirm the original page and capture time.');
  if(!file || !/\.html?$/i.test(file.name) || file.size<1 || file.size>4000000)
    throw new Error('Choose the unmodified HTML response, under 4 MB.');
  const bytes=await file.arrayBuffer();
  validateMdundoUpload(new TextDecoder('utf-8',{fatal:true}).decode(bytes),capturedAt,now);
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  const sha=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
  const form=new FormData();
  form.set('source_key','mdundo_ke');form.set('source_endpoint',MDUndo_ENDPOINT);
  form.set('original',new File([bytes],file.name,{type:'text/html'}));
  form.set('target_period_key','');form.set('captured_at',capturedAt);form.set('original_sha256',sha);form.set('acknowledgement',MDUndo_ACK);
  return form;
}
