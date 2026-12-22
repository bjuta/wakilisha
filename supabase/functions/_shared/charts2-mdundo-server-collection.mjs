import {parseMdundoKenya} from './charts2-source-parsers.mjs';

// Only the caller's admitted fixed endpoint may supply bytes. Keep a qualifying
// original intact; never merge, fill, or reorder ranks across responses.
export async function collectQualifiedMdundo(fetchOriginal) {
  let sawResponse=false;
  let lastError;
  for(let attempt=0;attempt<3;attempt++){
    if(attempt) await new Promise(resolve=>setTimeout(resolve,attempt*500));
    let result;
    try { result=await fetchOriginal(attempt); }
    catch(error) { lastError=error; continue; }
    sawResponse=true;
    try {
      const parsed=parseMdundoKenya(new TextDecoder('utf-8',{fatal:true}).decode(result.bytes));
      if(parsed.observed_depth>=98 && parsed.observed_depth<=100 &&
          parsed.rows.every(row=>typeof row.title==='string' && row.title.trim() &&
            typeof row.artist==='string' && row.artist.trim()))
        return result;
    } catch(error) { lastError=error; }
  }
  if(!sawResponse && lastError) throw lastError;
  throw new Error('charts2_mdundo_depth_unqualified');
}
