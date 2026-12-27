import { supabase } from "@/lib/supabase";

export const RECORDING_POLICY_SHA = "9ca4015af2d5b5e5e9031ede676cd21262f0733ec258d082898c49889f4a3011";
export const RECORDING_DIMENSIONS = ["identity","isrc","registry","release","duration","artwork","credits","preview","destination"] as const;
export type RecordingDimension = typeof RECORDING_DIMENSIONS[number];
export type ResearchEdition = {editionId:string;date:string;rankingSha:string};
export type ResearchTarget = {recordingId:string;determinationEventId:string;determinationRevision:number;title:string|null;artist:string|null};
export type DimensionOutcome = {discovered:number;automaticallyApplied:number;awaitingReview:number;conflicting:number;unavailable:number;registrySatisfied?:number};
export type RegistryReconciliation = {recordingId:string;determinationEventId:string;determinationRevision:number;lookupStatus:string;boundTrackId:string|null;matchedTrackId:string|null;candidateCount:number;collisionCount:number;dimensions:Partial<Record<RecordingDimension,{status:string;reason:string}>>};
export type ResearchKnowledgeResult = {isrc:number;historicalIsrc?:number;duration:number;enrichmentDecisions?:number;registryReconciliation?:RegistryReconciliation[];outcomes?:Partial<Record<RecordingDimension,DimensionOutcome>>};
export type ResearchGrant = {id:string;targetMode:"edition"|"selection";editionId:string|null;targets:ResearchTarget[];
 dimensions:RecordingDimension[];expiresAt:string;approvedAt:string;reason:string;state:"active"|"expired"|"revoked";
 requestedAt:string|null;revokeReason:string|null;progress:Record<string,number>;knowledgeResult:ResearchKnowledgeResult|null;
 cohort:{recordingId:string;caseId:string;jobId:string}[]|null;jobs:{recordingId:string;jobId:string;status:string}[]};

async function rpc<T>(name:string,args:Record<string,unknown>={}):Promise<T>{
 const {data,error}=await supabase.rpc(name,args);
 if(error)throw new Error(error.message);
 return data as T;
}
export const loadResearchEditions=()=>rpc<ResearchEdition[]>("admin_mizizi_recording_research_editions_v1");
export const searchResearchTargets=(query:string,edition:string|null)=>rpc<ResearchTarget[]>(
 "admin_mizizi_recording_research_targets_v1",{p_query:query,p_edition:edition});
export const loadResearchGrants=()=>rpc<ResearchGrant[]>("admin_mizizi_recording_research_grants_v1");
export function approveResearchGrant(input:{edition:ResearchEdition|null;ids:string[];dimensions:RecordingDimension[];expires:string;reason:string}){
 return rpc<string>("admin_approve_mizizi_recording_research_grant_v1",{
  p_mode:input.edition?"edition":"selection",p_edition:input.edition?.editionId??null,
  p_ranking:input.edition?.rankingSha??null,p_recordings:input.edition?null:input.ids,
  p_dimensions:input.dimensions,p_policy:RECORDING_POLICY_SHA,p_expires:input.expires,p_reason:input.reason
 });
}
export const startResearchGrant=(id:string)=>rpc<void>("admin_start_mizizi_recording_research_grant_v1",{p_grant:id});
export const revokeResearchGrant=(id:string,reason:string)=>rpc<void>("admin_revoke_mizizi_recording_research_grant_v1",{p_grant:id,p_reason:reason});

export const admitResearchProviderLink=(grant:string,recording:string,evidence:string,reason:string)=>
 rpc<unknown>("admin_admit_mizizi_recording_provider_link_v1",{
  p_grant:grant,p_recording:recording,p_evidence:evidence,p_reason:reason.trim()
 });

export const reviewResearchProfile=(grant:string,recording:string,evidence:string,fields:string[],reason:string,artist:string|null,expectedState:string|null=null)=>
 rpc<unknown>("admin_review_mizizi_recording_profile_v1",{
  p_grant:grant,p_recording:recording,p_evidence:evidence,p_fields:fields,p_reason:reason.trim(),p_artist:artist,p_expected_state:expectedState
 });

export type ResearchArtistMatch={artist_id:string;display_name:string;artist_slug:string;status:string;origin_iso2:string|null};
export const searchResearchArtists=(name:string)=>rpc<ResearchArtistMatch[]>("admin_search_registry_artists",{
 p_query:name.slice(0,100),p_limit:20
});

export type ResearchArtworkAsset={id:string;slug:string;rights_status:string;country_code:string|null};
export async function findResearchArtwork(url:string):Promise<ResearchArtworkAsset[]>{
 const {data,error}=await supabase.from("registry_media_assets")
  .select("id,slug,rights_status,country_code").eq("url",url).eq("status","active")
  .eq("media_kind","image").eq("asset_purpose","track_artwork").eq("country_code","KE")
  .in("rights_status",["owned","licensed","public_domain"]).limit(5);
 if(error)throw new Error(error.message);
 return data??[];
}
export const reviewResearchArtwork=(grant:string,recording:string,evidence:string,asset:string,reason:string)=>
 rpc<unknown>("admin_review_mizizi_recording_artwork_v1",{
  p_grant:grant,p_recording:recording,p_evidence:evidence,p_asset:asset,p_reason:reason.trim()
 });

