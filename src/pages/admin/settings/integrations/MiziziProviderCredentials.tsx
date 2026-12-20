import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { WkSurface } from "@/components/design-system/primitives/Surface";
import { WkPasswordField } from "@/components/design-system/primitives/Field";
import { WkUploadField } from "@/components/design-system/primitives/UploadField";

type Key = string;
type Status = Record<Key,{configured:boolean;updatedAt:string|null}>;
type WorkerLogin = {role:string;login_enabled:boolean;authorized:boolean;connections:number};
type ProviderGroup = {title:string;description:string;fields:{key:Key;label:string;secret:boolean;file:boolean}[]};

async function request(body: Record<string,unknown>) {
  const {data,error} = await supabase.functions.invoke("mizizi-provider-credentials",{body});
  if (error || !data || data.error) throw new Error("Could not reach credential settings. Check your permissions and try again.");
  return data as {status?:Status;providers?:ProviderGroup[];workerLogins?:WorkerLogin[];ok?:boolean};
}

export function MiziziProviderCredentials() {
  const [status,setStatus] = useState<Status>({});
  const [groups,setGroups] = useState<ProviderGroup[]>([]);
  const [workerLogins,setWorkerLogins] = useState<WorkerLogin[]|null>(null);
  const [values,setValues] = useState<Partial<Record<Key,string>>>({});
  const [busy,setBusy] = useState<string|null>(null);
  const [confirmRemove,setConfirmRemove] = useState<Key|null>(null);
  const [message,setMessage] = useState("");
  const refresh = useCallback(async () => {
    const result = await request({action:"status"});
    if (!result.status || !Array.isArray(result.providers)) throw new Error("Credential status unavailable.");
    setStatus(result.status);
    setGroups(result.providers);
    setWorkerLogins(result.workerLogins??null);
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
      <p className="text-[12px] text-[var(--wk-text-muted)]">Manage research keys in one place. Changes to shared provider credentials also affect their platform integrations.</p>
    </div>
    <section className="space-y-2 rounded-lg border border-[var(--wk-border)] p-4">
      <h3 className="font-semibold text-[var(--wk-text)]">Recording worker database access</h3>
      {!workerLogins?.length ? <p role="status">Database roles unavailable. Apply the worker access migration and refresh.</p> :
        workerLogins.map(role=><p key={role.role} className="text-[12px]">
          {role.role} · {!role.login_enabled ? "Login disabled" : !role.authorized ? "Authorization disabled" : "Authorized"} · {role.connections} connections
        </p>)}
      <p className="text-[12px] text-[var(--wk-text-muted)]">Rotate access on the worker server using the documented staging and activation commands. Active work can finish on the previous login.</p>
      <button type="button" className="wk-button wk-button-sm" onClick={()=>void refresh().catch(()=>setMessage("Database access status unavailable."))}>Refresh access status</button>
    </section>
    {groups.map(group=><section key={group.title} className="space-y-3 rounded-lg border border-[var(--wk-border)] p-4">
      <h3 className="font-semibold text-[var(--wk-text)]">{group.title}</h3>
      <p className="text-[12px] text-[var(--wk-text-muted)]">{group.description}</p>
      {group.fields.map(field=><div key={field.key} className="space-y-2">
        <label className="block text-[12px] text-[var(--wk-text)]" htmlFor={field.key}>{field.label} · {status[field.key] ? status[field.key]?.configured?"Configured":"Not configured":"Status unknown"}</label>
        {field.file ? <WkUploadField id={field.key} accept=".p8,.pem"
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
    <p className="text-[12px] text-[var(--wk-text-muted)]">Worker database credentials remain on the server. Provider keys can be updated here.</p>
    {message && <p role="status" className="text-[12px] text-[var(--wk-text-muted)]">{message}</p>}
  </WkSurface>;
}

