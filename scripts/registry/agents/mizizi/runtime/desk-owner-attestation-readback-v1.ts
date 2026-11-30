/** Service-lease-only metadata readback for a human owner's own G2 factual Note.
 * This is NEVER an independently reviewed Note and NEVER a model/context grant.
 * No Note text, locator, source body or recording selection crosses this boundary.
 */
import type {WorkerRpc} from "./research-worker-cycle-v1.ts";
import type {DeskSearchScopeV1} from "./desk-research-gateway-v1.ts";

const UUID=/^[a-f0-9]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const SHA=/^[a-f0-9]{64}$/;
const SCOPE_KEYS=["jobId","caseId","workspaceId","expectedRevision","workerId","leaseExpiresAt"] as const;
const PACKET_KEYS=["contract","scope","caseId","workspaceId","expectedRevision",
 "membershipSha256","observationSha256","noteId","noteSha256","reviewRevision",
 "authorId","reviewerId","reviewMode","independent","verified","modelUseEligible",
 "modelProcessingAllowed","canPublish","validUntil"] as const;
const fail=():never=>{throw Error("MIZIZI_DESK_OWNER_ATTESTATION_READBACK_DENIED");};
function exact(value:unknown,keys:readonly string[]):value is Record<string,unknown>{
 return !!value&&typeof value==="object"&&!Array.isArray(value)&&
  Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
}
export type DeskOwnerAttestationV1=Readonly<{
 contract:"mizizi.desk.owner_attestation_readback.v1";
 scope:DeskSearchScopeV1;caseId:string;workspaceId:string;expectedRevision:number;
 membershipSha256:string;observationSha256:string;noteId:string;noteSha256:string;
 reviewRevision:number;authorId:string;reviewerId:string;reviewMode:"owner_attested";
 independent:false;verified:false;modelUseEligible:false;modelProcessingAllowed:false;
 canPublish:false;validUntil:string;
}>;
export type DeskOwnerAttestationSubjectV1=Readonly<{
 membershipSha256:string;observationSha256:string;
}>;
export function validateDeskOwnerAttestationV1(
 packet:unknown,scope:DeskSearchScopeV1,subject:DeskOwnerAttestationSubjectV1,nowMs:number
):DeskOwnerAttestationV1{
 if(!exact(packet,PACKET_KEYS)||!exact(packet.scope,SCOPE_KEYS))return fail();
 const p=packet as unknown as DeskOwnerAttestationV1;
 if(p.contract!=="mizizi.desk.owner_attestation_readback.v1"||
  SCOPE_KEYS.some(k=>p.scope[k]!==scope[k])||
  p.caseId!==scope.caseId||p.workspaceId!==scope.workspaceId||
  p.expectedRevision!==scope.expectedRevision||
  p.membershipSha256!==subject.membershipSha256||
  p.observationSha256!==subject.observationSha256||
  !UUID.test(p.noteId)||!SHA.test(p.noteSha256)||
  !Number.isSafeInteger(p.reviewRevision)||p.reviewRevision<1||
  !UUID.test(p.authorId)||p.reviewerId!==p.authorId||
  p.reviewMode!=="owner_attested"||p.independent!==false||
  p.verified!==false||p.modelUseEligible!==false||
  p.modelProcessingAllowed!==false||p.canPublish!==false||
  typeof p.validUntil!=="string"||!Number.isFinite(Date.parse(p.validUntil))||
  Date.parse(p.validUntil)<=nowMs||
  Date.parse(p.validUntil)>Date.parse(scope.leaseExpiresAt))return fail();
 return Object.freeze({...p,scope:Object.freeze({...scope})});
}
export async function readDeskOwnerAttestationV1(
 rpc:WorkerRpc,scope:DeskSearchScopeV1,subject:DeskOwnerAttestationSubjectV1,
 now:()=>number=Date.now
):Promise<DeskOwnerAttestationV1|null>{
 if(typeof rpc!=="function"||typeof now!=="function"||!exact(scope,SCOPE_KEYS)||
  !UUID.test(scope.jobId)||!UUID.test(scope.caseId)||!UUID.test(scope.workspaceId)||
  !Number.isSafeInteger(scope.expectedRevision)||scope.expectedRevision<1||
  typeof scope.workerId!=="string"||
  !/^mizizi-chart:[a-f0-9]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(scope.workerId)||
  !Number.isFinite(Date.parse(scope.leaseExpiresAt))||
  Date.parse(scope.leaseExpiresAt)<=now()||
  !subject||!SHA.test(subject.membershipSha256)||!SHA.test(subject.observationSha256))
  return fail();
 const reply=await rpc("mizizi_read_desk_owner_attestation_v1",{p_scope:scope});
 if(!reply||reply.error)return fail();
 if(reply.data===null)return null; // No owner-attested Note is normal.
 return validateDeskOwnerAttestationV1(reply.data,scope,subject,now());
}
