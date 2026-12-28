/**
 * MIZIZI Stage 1 Apple Music Recording pilot.
 * Uses an exact, currently confirmed Chart Recording provider lead, never a
 * search hit. No canonical Registry write, publication or playback authority.
 * Inspections stay private; persistence requires a JIT role and documented
 * source-use authority. Identity remains pending independent review.
 */
import { createHash, createPrivateKey, sign } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createRegistryPool } from "../../../phase1-db";

type Result = Readonly<{ rows: readonly Record<string, unknown>[]; rowCount: number | null }>;
export type RecordingPilotQueryV1 = (sql: string, values: readonly unknown[]) => Promise<Result>;
export type RecordingPilotInputV1 = Readonly<{
  mode: "inspect" | "record";
  workspaceId: string;
  recordingId: string;
  determinationEventId: string;
  determinationRevision: number;
  sourceUseBasis?: "first_party" | "documented_consent" | "documented_contract" | "open_license" | "research_observation";
  sourceUseDetail?: string;
  verificationRef?: string;
}>;
export type RecordingPilotResultV1 = Readonly<{
  contract: "mizizi.recording_apple_music_pilot.v1";
  status: "candidate_observed" | "identity_conflict";
  provider: "apple_music";
  objectId: string;
  labelMatch: Readonly<{ title: boolean; artist: boolean }>;
  observation: Readonly<Record<string, unknown>>;
  persisted: boolean;
  evidenceId: string | null;
  caseId: string | null;
  independentReviewRequired: true;
  publicationAllowed: false;
  playbackAllowed: false;
}>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SAFE_ID = /^[0-9]{4,24}$/;
const SHA = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const norm = (value: string) => value.normalize("NFKC").toLowerCase()
  .replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ").trim();
const text = (value: unknown, max = 500): string | null =>
  typeof value === "string" && value.trim() && value.length <= max ? value.trim() : null;

const READ = `select mizizi_private.read_recording_research_lead_v1(
  $1::uuid,$2::uuid,$3::uuid,$4::integer
) as lead`;
const OPEN = `select mizizi_private.open_recording_research_case_v1(
  $1::uuid,$2::uuid,$3::uuid,$4::integer,$5::text
) as case_id`;
const CASE = `select mizizi_private.read_recording_research_case_revision_v1(
  $1::uuid,$2::uuid,$3::uuid
) as revision`;
const WRITE = `select mizizi_private.record_recording_research_evidence_v1(
  $1::uuid,$2::uuid,$3::integer,$4::uuid,$5::uuid,$6::integer,
  $7::text,$8::jsonb,$9::text,$10::text,$11::text,$12::text,
  $13::text,$14::timestamptz,$15::text,$16::text,$17::text,$18::text
) as evidence_id`;
const POLICY = "charts.recording_research.v1";

function rowOf(response: Result, key: string): unknown {
  if (response?.rowCount !== 1 || response.rows?.length !== 1 ||
      !Object.hasOwn(response.rows[0], key))
    throw new Error("MIZIZI_RECORDING_UNIQUE_AUTHORITY_REQUIRED");
  return response.rows[0][key];
}
function obj(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new TypeError("MIZIZI_RECORDING_INVALID_PROVIDER_OBJECT");
  return value as Record<string, unknown>;
}
function inputValid(v: RecordingPilotInputV1): void {
  if (!UUID.test(v.workspaceId) || !UUID.test(v.recordingId) ||
      !UUID.test(v.determinationEventId) || !Number.isSafeInteger(v.determinationRevision) ||
      v.determinationRevision < 1 || !["record","inspect"].includes(v.mode))
    throw new TypeError("MIZIZI_RECORDING_PILOT_INVALID_REQUEST");
  if (v.mode === "record" && (
      !["first_party","documented_consent","documented_contract","open_license","research_observation"].includes(v.sourceUseBasis || "") ||
      !text(v.sourceUseDetail,4000) || (v.sourceUseDetail?.length ?? 0)<12 ||
      !text(v.verificationRef,1000) || (v.verificationRef?.length ?? 0)<12
    ))
    throw new TypeError("MIZIZI_RECORDING_PILOT_SOURCE_USE_PROOF_REQUIRED");
}
function parseLead(raw: unknown, v: RecordingPilotInputV1) {
  const lead = obj(raw);
  if (lead.recordingId !== v.recordingId ||
      lead.determinationEventId !== v.determinationEventId ||
      lead.determinationRevision !== v.determinationRevision ||
      !text(lead.title,500) || !text(lead.artist,500) ||
      !Array.isArray(lead.leads))
    throw new TypeError("MIZIZI_RECORDING_PILOT_STALE_LEAD");
  const options = lead.leads.map(x => obj(x))
    .filter(x => x.provider === "apple_music" && typeof x.objectId === "string" &&
      SAFE_ID.test(x.objectId));
  const ids = [...new Set(options.map(x => String(x.objectId)))];
  if (ids.length !== 1) throw new TypeError("MIZIZI_RECORDING_PILOT_AMBIGUOUS_APPLE_LEAD");
  return { id: ids[0], title: String(lead.title), artist: String(lead.artist) };
}
function safeHttpsUrl(value: unknown, hosts: readonly string[]): string | null {
  const s = text(value,2048);
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" || u.username || u.password ||
        !hosts.some(h => u.hostname === h || u.hostname.endsWith("." + h))) return null;
    return s;
  } catch { return null; }
}
export function parseAppleMusicSongV1(raw: unknown, objectId: string) {
  const root=obj(raw),data=root.data;
  if (!Array.isArray(data) || data.length !== 1) throw new TypeError("MIZIZI_APPLE_MUSIC_EMPTY_RESPONSE");
  const song=obj(data[0]);
  if (song.type !== "songs" || song.id !== objectId)
    throw new TypeError("MIZIZI_APPLE_MUSIC_OBJECT_DRIFT");
  const attr=obj(song.attributes);
  const title=text(attr.name), artist=text(attr.artistName);
  if (!title || !artist) throw new TypeError("MIZIZI_APPLE_MUSIC_LABELS_MISSING");
  const artwork=objOrNull(attr.artwork);
  const template = artwork ? text(artwork.url,2048) : null;
  const artworkUrl = template ? safeHttpsUrl(
    template.replaceAll("{w}","600").replaceAll("{h}","600"), ["mzstatic.com","apple.com"]
  ) : null;
  const previews=Array.isArray(attr.previews)?attr.previews:[];
  const previewUrl=previews.length?
    safeHttpsUrl(obj(previews[0]).url,["apple.com","itunes.apple.com","mzstatic.com"]):null;
  const duration=typeof attr.durationInMillis === "number" &&
    Number.isSafeInteger(attr.durationInMillis) && attr.durationInMillis>0
    ? attr.durationInMillis:null;
  const relationships=objOrNull(song.relationships)??{};
  const albumRelationship=objOrNull(relationships.albums)??{};
  const albumRows=Array.isArray(albumRelationship.data)?albumRelationship.data:[];
  const albumId=albumRows.length===1?text(obj(albumRows[0]).id,24):null;
  const included=Array.isArray(root.included)?root.included.map(obj):[];
  const album=albumId?included.find(x=>x.type==="albums"&&x.id===albumId):undefined;
  const albumAttr=album?obj(album.attributes):{};
  const trackNumber=Number.isSafeInteger(attr.trackNumber)&&Number(attr.trackNumber)>0?Number(attr.trackNumber):null;
  const discNumber=Number.isSafeInteger(attr.discNumber)&&Number(attr.discNumber)>0?Number(attr.discNumber):null;
  return Object.freeze({
    title,artist,albumId,
    releaseTitle:text(albumAttr.name)||text(attr.albumName),
    releaseDate:text(albumAttr.releaseDate,32)||text(attr.releaseDate,32),
    releaseType:text(albumAttr.albumType,32),
    releaseUpc:text(albumAttr.upc,24),
    label:text(albumAttr.recordLabel,200)||text(albumAttr.recordLabelName,200),
    trackNumber,discNumber,composer:text(attr.composerName),
    isrc:text(attr.isrc,24),
    durationMs:duration,
    artworkUrl,previewUrl,
    providerUrl:safeHttpsUrl(attr.url,["music.apple.com"]),
    source: "apple_music:catalog:ke:songs:"+objectId,
  });
}
function objOrNull(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v)
    ? v as Record<string, unknown> : null;
}

/** Adapter must use official Apple Music KE catalog. Never forward credential
 * material into evidence, logs or results. The SQL gateway does the final
 * determination and revision recheck inside the write transaction.
 */
export async function runRecordingAppleMusicPilotV1(
  query: RecordingPilotQueryV1,
  fetchSong: (objectId: string) => Promise<unknown>,
  v: RecordingPilotInputV1,
  now: () => string = () => new Date().toISOString(),
): Promise<RecordingPilotResultV1> {
  inputValid(v);
  if (typeof query !== "function" || typeof fetchSong !== "function")
    throw new TypeError("MIZIZI_RECORDING_PILOT_MISSING_EXECUTOR");
  const login=await query("select session_user::text as login_role",[]);
  if (rowOf(login,"login_role") !== "mizizi_executor")
    throw new Error("MIZIZI_RECORDING_PILOT_JIT_LOGIN_REQUIRED");
  const vals=[v.workspaceId,v.recordingId,v.determinationEventId,v.determinationRevision];
  const lead=parseLead(rowOf(await query(READ,vals),"lead"),v);
  const providerResponse=await fetchSong(lead.id);
  const observation=parseAppleMusicSongV1(providerResponse,lead.id);
  const matched={title:norm(observation.title)===norm(lead.title),
    artist:norm(observation.artist)===norm(lead.artist)};
  const status=matched.title&&matched.artist?"candidate_observed":"identity_conflict";
  const result: RecordingPilotResultV1 = Object.freeze({
    contract:"mizizi.recording_apple_music_pilot.v1",status,provider:"apple_music",
    objectId:lead.id,labelMatch:Object.freeze(matched),observation,
    persisted:false,evidenceId:null,caseId:null,independentReviewRequired:true,
    publicationAllowed:false,playbackAllowed:false,
  });
  // A conflicting version may be investigated, but cannot be silently
  // promoted to verified evidence or a Charts media destination.
  if (v.mode==="inspect" || status==="identity_conflict") return result;
  const observedAt=now();
  if (!Number.isFinite(Date.parse(observedAt)) ||
      Date.parse(observedAt)>Date.now()+60_000)
    throw new TypeError("MIZIZI_RECORDING_INVALID_OBSERVATION_CLOCK");
  const sourceFingerprint=SHA(providerResponse);
  const claim={
    ...observation,
    artworkUrl:null,
    previewUrl:null,
    identity_status:"pending_independent_review",
    chart_title:lead.title,chart_artist:lead.artist,
    title_artist_exact:true,
    display_allowed:false,playback_allowed:false,
  };
  await query("begin",[]);
  try {
    // Do not rely on the pre-network determination read. A newer revision
    // or revocation must abort the transaction before any evidence is written.
    const latest=parseLead(rowOf(await query(READ,vals),"lead"),v);
    if (latest.id!==lead.id || latest.title!==lead.title || latest.artist!==lead.artist)
      throw new Error("MIZIZI_RECORDING_PILOT_SOURCE_DRIFT");
    const caseId=rowOf(await query(OPEN,[...vals,POLICY]),"case_id");
    if (typeof caseId!=="string" || !UUID.test(caseId))
      throw new Error("MIZIZI_RECORDING_PILOT_CASE_ADMISSION_FAILED");
    const revision=rowOf(await query(CASE,[caseId,v.workspaceId,v.recordingId]),"revision");
    if (!Number.isSafeInteger(revision) || Number(revision)<1)
      throw new Error("MIZIZI_RECORDING_PILOT_CASE_REVISION_UNVERIFIED");
    const evidenceId=rowOf(await query(WRITE,[
      v.workspaceId,caseId,revision,v.recordingId,v.determinationEventId,
      v.determinationRevision,"registry.recording.identity",JSON.stringify(claim),
      "apple_music",lead.id,"KE",observation.source,sourceFingerprint,observedAt,
      "apple_music:catalog:ke:songs:"+lead.id,
      v.sourceUseBasis,v.sourceUseDetail,v.verificationRef,
    ]),"evidence_id");
    if (typeof evidenceId!=="string" || !UUID.test(evidenceId))
      throw new Error("MIZIZI_RECORDING_PILOT_EVIDENCE_NOT_CONFIRMED");
    await query("commit",[]);
    return Object.freeze({...result,persisted:true,evidenceId,caseId});
  } catch(e) {
    await query("rollback",[]).catch(()=>{});
    throw e;
  }
}

export function parseRecordingPilotArgumentsV1(argv: readonly string[]): RecordingPilotInputV1 {
  const names=new Set(["mode","workspace-id","recording-id","event-id","revision",
    "source-use-basis","source-use-detail","verification-ref","confirm"]);
  const opts=new Map<string,string>();
  for(const arg of argv){
    const i=arg.indexOf("="),key=arg.slice(2,i);
    if(!arg.startsWith("--")||i<3||!names.has(key)||opts.has(key))
      throw new TypeError("MIZIZI_RECORDING_PILOT_UNREVIEWED_ARGUMENT");
    opts.set(key,arg.slice(i+1));
  }
  const mode=opts.get("mode")??"inspect";
  if(mode!=="inspect"&&mode!=="record") throw new TypeError("MIZIZI_RECORDING_PILOT_INVALID_MODE");
  if(mode==="record"&&opts.get("confirm")!=="MIZIZI_PRIVATE_RECORDING_EVIDENCE")
    throw new TypeError("MIZIZI_RECORDING_PILOT_EXPLICIT_CONFIRMATION_REQUIRED");
  const revision=Number(opts.get("revision"));
  const v:RecordingPilotInputV1={mode,workspaceId:opts.get("workspace-id")||"",
    recordingId:opts.get("recording-id")||"",
    determinationEventId:opts.get("event-id")||"",determinationRevision:revision,
    sourceUseBasis:opts.get("source-use-basis") as RecordingPilotInputV1["sourceUseBasis"],
    sourceUseDetail:opts.get("source-use-detail"),
    verificationRef:opts.get("verification-ref")};
  inputValid(v);
  return Object.freeze(v);
}

export function appleMusicDeveloperToken(env:NodeJS.ProcessEnv):string {
  const privateKey=env.APPLE_MUSIC_PRIVATE_KEY?.replace(/\\n/g,"\n");
  const teamId=env.APPLE_MUSIC_TEAM_ID;
  const keyId=env.APPLE_MUSIC_KEY_ID;
  if (!privateKey || !teamId || !keyId)
    throw new Error("MIZIZI_APPLE_MUSIC_AUTHORITY_NOT_CONFIGURED");
  const issued=Math.floor(Date.now()/1000);
  const enc=(value:unknown)=>Buffer.from(JSON.stringify(value)).toString("base64url");
  const message=enc({alg:"ES256",kid:keyId})+"."+enc({iss:teamId,iat:issued,exp:issued+600});
  const signature=sign("sha256",Buffer.from(message),{
    key:createPrivateKey(privateKey),dsaEncoding:"ieee-p1363",
  }).toString("base64url");
  return message+"."+signature;
}
export async function appleMusicCatalogSong(objectId:string,env:NodeJS.ProcessEnv=process.env):Promise<unknown> {
  const response=await fetch(
    "https://api.music.apple.com/v1/catalog/ke/songs/"+encodeURIComponent(objectId)+"?include=albums,artists",
    {headers:{Authorization:"Bearer "+appleMusicDeveloperToken(env),Accept:"application/json"},
      signal:AbortSignal.timeout(12000)},
  );
  if(!response.ok) throw new Error("MIZIZI_APPLE_MUSIC_CATALOG_HTTP_"+response.status);
  return response.json();
}
export function appleMusicCatalogSearchTermV1(title:string,artist:string,verifiedIsrc?:string):string {
  const code=verifiedIsrc?.trim().replace(/[-\s]/g,"").toUpperCase();
  return code&&/^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(code)?code:title+" "+artist;
}
export async function appleMusicCatalogSearch(title:string,artist:string,env:NodeJS.ProcessEnv=process.env,verifiedIsrc?:string):Promise<unknown> {
  const url=new URL("https://api.music.apple.com/v1/catalog/ke/search");
  url.searchParams.set("term",appleMusicCatalogSearchTermV1(title,artist,verifiedIsrc));
  url.searchParams.set("types","songs");
  url.searchParams.set("limit","5");
  const response=await fetch(url,{headers:{Authorization:"Bearer "+appleMusicDeveloperToken(env),Accept:"application/json"},signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw new Error("MIZIZI_APPLE_MUSIC_CATALOG_HTTP_"+response.status);
  return response.json();
}
async function main(): Promise<void> {
  const args=parseRecordingPilotArgumentsV1(process.argv.slice(2));
  const pool=createRegistryPool();
  const client=await pool.connect();
  try {
    const data=await runRecordingAppleMusicPilotV1(
      async (sql,values)=>{
        const r=await client.query(sql,[...values]);
        return {rows:r.rows,rowCount:r.rowCount};
      },appleMusicCatalogSong,args,
    );
    // Deliberately do not print URLs, raw provider payloads or credentials.
    process.stdout.write(JSON.stringify({
      contract:data.contract,status:data.status,provider:data.provider,
      objectId:data.objectId,labelMatch:data.labelMatch,
      persisted:data.persisted,evidenceId:data.evidenceId,caseId:data.caseId,
      independentReviewRequired:true,publicationAllowed:false,playbackAllowed:false,
    })+"\n");
  } finally {
    client.release();
    await pool.end();
  }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  main().catch((e)=>{
    const msg=e instanceof Error?e.message:"unknown";
    console.error("MIZIZI_RECORDING_PILOT_STOP_"+msg);
    process.exitCode=1;
  });
}
