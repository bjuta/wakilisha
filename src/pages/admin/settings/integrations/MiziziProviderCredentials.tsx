import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { WkSurface } from "@/components/design-system/primitives/Surface";
import { WkPasswordField } from "@/components/design-system/primitives/Field";
import { WkUploadField } from "@/components/design-system/primitives/UploadField";

const groups = [
  {title:"Brave Search", description:"Open-web discovery for MIZIZI research.", fields:[
    {key:"MIZIZI_BRAVE_SEARCH_API_KEY",label:"Brave Search API key",secret:true},
  ]},
  {title:"Anthropic", description:"Shared Claude API credential for authorized Anthropic workflows. Brave remains the discovery provider.", fields:[
    {key:"ANTHROPIC_API_KEY",label:"Anthropic API key",secret:true},
  ]},
  {title:"Apple Music", description:"Shared platform credentials for recording research and Apple Music.", fields:[
    {key:"APPLE_MUSIC_TEAM_ID",label:"Apple Team ID",secret:false},
    {key:"APPLE_MUSIC_KEY_ID",label:"Apple Key ID",secret:false},
    {key:"APPLE_MUSIC_PRIVATE_KEY",label:"Apple .p8 private key",secret:true,file:true},
  ]},
  {title:"Spotify", description:"Shared platform credentials for recording research and Spotify.", fields:[
    {key:"SPOTIFY_CLIENT_ID",label:"Spotify Client ID",secret:false},
    {key:"SPOTIFY_CLIENT_SECRET",label:"Spotify Client Secret",secret:true},
  ]},
] as const;
type Key = typeof groups[number]["fields"][number]["key"];
type Status = Partial<Record<Key,{configured:boolean;updatedAt:string|null}>>;

async function request(body: Record<string,unknown>) {
  const {data,error} = await supabase.functions.invoke("mizizi-provider-credentials",{body});
  if (error || !data || data.error) throw new Error("Could not reach credential settings. Check your permissions and try again.");
  return data as {status?:Status;ok?:boolean};
}

export function MiziziProviderCredentials() {
  const [status,setStatus] = useState<Status>({});
  const [values,setValues] = useState<Partial<Record<Key,string>>>({});
  const [busy,setBusy] = useState<string|null>(null);
  const [confirmRemove,setConfirmRemove] = useState<Key|null>(null);
  const [message,setMessage] = useState("");
  const refresh = useCallback(async () => {
    const result = await request({action:"status"});
    if (!result.status) throw new Error("Credential status unavailable.");
    setStatus(result.status);
  },[]);
  useEffect(()=>{void refresh().catch(()=>setMessage("Credential status unavailable."));},[refresh]);
  const change = async (key:Key, action:"save"|"clear") => {
    setConfirmRemove(null);
    setBusy(key); setMessage("");
    try {
      const result=await request({action,key,...(action==="save"?{value:values[key]??""}:{})});
      if (!result.ok) throw new Error("Credential update failed.");
      setValues(v=>({...v,[key]:""}));
      await refresh();
      setMessage(action==="save"?"Credential saved.":"Credential removed.");
    } catch (error) { setMessage(error instanceof Error?error.message:"Credential update failed."); }
    finally { setBusy(null); }
  };
  return <WkSurface className="p-5 space-y-4">
    <div>
      <h2 className="text-[14px] font-bold text-[var(--wk-text)]">MIZIZI provider credentials</h2>
      <p className="text-[12px] text-[var(--wk-text-muted)]">Manage research keys in one place. Anthropic, Apple Music and Spotify changes also affect their shared platform integrations.</p>
    </div>
    {groups.map(group=><section key={group.title} className="space-y-3 rounded-lg border border-[var(--wk-border)] p-4">
      <h3 className="font-semibold text-[var(--wk-text)]">{group.title}</h3>
      <p className="text-[12px] text-[var(--wk-text-muted)]">{group.description}</p>
      {group.fields.map(field=><div key={field.key} className="space-y-2">
        <label className="block text-[12px] text-[var(--wk-text)]" htmlFor={field.key}>{field.label} · {status[field.key] ? status[field.key]?.configured?"Configured":"Not configured":"Status unknown"}</label>
        {"file" in field ? <WkUploadField id={field.key} accept=".p8,.pem"
          ariaLabel="Choose Apple Music private key" label="Choose private key"
          description={values[field.key]?"Key ready to save":"Select a .p8 or .pem file"}
          onSelect={async files=>{
            const file=files?.[0];
            if (!file) return;
            if (file.size>16384) {setMessage("Private key file is too large.");return;}
            try {const value=await file.text();setValues(v=>({...v,[field.key]:value}));}
            catch {setMessage("Could not read the private key file.");}
          }} /> : field.secret ?
          <WkPasswordField value={values[field.key]??""} ariaLabel={field.label} autoComplete="new-password"
            onChange={value=>setValues(v=>({...v,[field.key]:value}))}/> :
          <input id={field.key} type="text" autoComplete="off" value={values[field.key]??""}
            onChange={e=>setValues(v=>({...v,[field.key]:e.target.value}))}
            className="w-full rounded-lg border border-[var(--wk-border)] bg-[var(--wk-bg)] p-2 text-[var(--wk-text)]"/>}
        <div className="flex gap-2">
          <button type="button" className="wk-button wk-button-primary wk-button-sm" disabled={!!busy||!values[field.key]?.trim()}
            onClick={()=>void change(field.key,"save")}>Save</button>
          <button type="button" className="wk-button wk-button-sm" disabled={!!busy||!status[field.key]?.configured}
            onClick={()=>setConfirmRemove(field.key)}>Remove</button>
        </div>
        {confirmRemove===field.key && <div role="group" aria-label="Confirm removal" className="space-y-2">
          <p className="text-[12px] text-[var(--wk-text-muted)]">Remove this credential? Shared integrations may stop working.</p>
          <button type="button" className="wk-button wk-button-sm" disabled={!!busy}
            onClick={()=>void change(field.key,"clear")}>Confirm removal</button>
          <button type="button" className="wk-button wk-button-sm" onClick={()=>setConfirmRemove(null)}>Cancel</button>
        </div>}
      </div>)}
    </section>)}
    <p className="text-[12px] text-[var(--wk-text-muted)]">Supabase service-role and management credentials remain server bootstrap settings. They cannot be edited here.</p>
    {message && <p role="status" className="text-[12px] text-[var(--wk-text-muted)]">{message}</p>}
  </WkSurface>;
}
