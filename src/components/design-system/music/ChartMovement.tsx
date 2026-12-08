import { WkStateBadge } from "@/components/design-system/primitives/StateBadge";
import { WkIcon } from "@/components/design-system/Icon";

type Movement = "up" | "down" | "same" | "new" | "re_entry";
type MovementProps = { movement?: Movement; movementAmount?: number | null; comparisonAvailable?: boolean };

export function describeChartMovement({movement, movementAmount, comparisonAvailable}: MovementProps): string {
  if (comparisonAvailable === false) return "No comparable previous edition";
  const valid = typeof movementAmount === "number" && Number.isInteger(movementAmount) && movementAmount > 0;
  switch (movement) {
    case "up": return valid ? `Up ${movementAmount}` : "Up, amount unavailable";
    case "down": return valid ? `Down ${movementAmount}` : "Down, amount unavailable";
    case "new": return "New entry";
    case "re_entry": return "Re-entry";
    case "same": return "No change";
    default: return "Movement unavailable";
  }
}

/** Shared Charts presentation only; the public projection owns comparison and rank arithmetic. */
export function ChartMovement({movement, movementAmount, comparisonAvailable, size = "compact"}: MovementProps & {size?: "compact" | "detail"}) {
  const description = describeChartMovement({movement, movementAmount, comparisonAvailable});
  const detail = size === "detail";
  if (comparisonAvailable === false || !movement) return <span title={description} className={detail ? "text-sm font-bold text-wk-text-muted" : "text-[10px] font-semibold text-wk-text-muted"}>{detail ? "Not available" : "N/A"}</span>;
  if (movement === "new" || movement === "re_entry") return <span title={description}><WkStateBadge tone="info" className="tracking-normal">{movement === "new" ? "New" : detail ? "Re-entry" : "RE"}</WkStateBadge><span className="sr-only">{description}</span></span>;
  if (movement === "same") return <span title={description} className={detail ? "text-sm font-bold text-wk-text" : "text-[11px] font-bold text-wk-text-faint"}>{detail ? "No change" : "—"}</span>;
  const valid = typeof movementAmount === "number" && Number.isInteger(movementAmount) && movementAmount > 0;
  return <span title={description} className={`inline-flex items-center gap-0.5 font-bold tabular-nums ${detail ? "text-[18px]" : "text-[11px]"} ${movement === "up" ? "text-wk-success" : "text-wk-danger"}`}>
    <WkIcon name={movement === "up" ? "ArrowUp" : "ArrowDown"} size={detail ? 14 : 11} aria-hidden="true" />
    <span aria-hidden="true">{movement === "up" ? "+" : "−"}{valid ? movementAmount : "—"}</span><span className="sr-only">{description}</span>
  </span>;
}
