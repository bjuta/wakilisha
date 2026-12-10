import { WkSelect } from "@/components/design-system/primitives/Select";

export type ReviewQueue = "matches" | "additions" | "priority" | "bulk" | "duplicates" | "saved" | "appearances" | "eligibility" | "excluded";

export function ReviewQueueNavigation({value,onChange,counts}: {
  value:ReviewQueue;onChange:(value:ReviewQueue)=>void;counts:Record<ReviewQueue,number>;
}) {
  const item=(id:ReviewQueue,label:string,group:string)=>({value:id,label:`${label} (${counts[id]})`,group});
  return <div className="min-w-0 w-full sm:max-w-xs" data-charts-review-queues>
    <WkSelect ariaLabel="Review Queue" value={value} onChange={id=>onChange(id as ReviewQueue)} options={[
      item("additions","Saved Additions","Review"),item("matches","New Matches","Review"),
      item("priority","By Points","Review"),item("bulk","Bulk Review","Review"),
      item("saved","Saved Recordings","Manage"),item("duplicates","Duplicates","Manage"),
      item("appearances","All Appearances","Manage"),
      item("eligibility","Eligibility Review","Manage"),item("excluded","Excluded Appearances","Manage"),
    ]}/>
  </div>;
}
