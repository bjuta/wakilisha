import type { ChartEditionArchiveItem } from "@/services/chartsPublic/viewModels";

export function ChartArchiveMovement({item}: {item: ChartEditionArchiveItem}) {
  if (item.comparisonAvailable === false) return <p className="mt-1 text-[10px] text-wk-text-muted">No comparable edition</p>;
  if (item.newCount === undefined || item.droppedCount === undefined) return null;
  if (item.newCount === 0 && item.droppedCount === 0) return <p className="mt-1 text-[10px] text-wk-text-muted">No arrivals or departures</p>;
  return <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] font-semibold tabular-nums">
    <span className="text-wk-success">{item.newCount} {item.recordingGoverned ? "arrivals" : "new"}</span>
    <span className="text-wk-danger">{item.droppedCount} out</span>
  </div>;
}
