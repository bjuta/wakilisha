import { WkIcon } from "@/components/design-system/Icon";

/**
 * Public Artist identity only. The caller must bind official to the exact
 * active Registry Artist UUID and a current representation read. Never use
 * this in a Release, Recording, music credit, ranked music row or player.
 * No data acquisition or status inference belongs in this component.
 */
export function ArtistVerificationMark({
  official,
  placement = "inline",
  tone = "theme",
  size = 16,
  className = "",
  iconClassName = "",
  visibleLabel = false,
}: {
  official: boolean | null | undefined;
  placement?: "inline" | "avatar";
  tone?: "theme" | "dark";
  size?: number;
  className?: string;
  iconClassName?: string;
  visibleLabel?: boolean;
}) {
  if (official !== true) return null;

  const label = "Verified Artist profile";
  const color = tone === "dark"
    ? "text-[var(--wk-brand-dot)]"
    : "text-[var(--wk-brand)]";
  const avatar = placement === "avatar";
  return (
    <span
      data-wk-artist-verification={placement}
      className={`${avatar ? "pointer-events-none absolute -bottom-0.5 -right-0.5 z-10 inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--wk-surface)] p-0.5" : "inline-flex shrink-0 items-center gap-1.5 align-middle"} ${className}`}
      title={visibleLabel && !avatar ? undefined : label}
    >
      <WkIcon
        name="BadgeCheck"
        size={size}
        className={`${avatar ? "text-[var(--wk-brand)]" : color} shrink-0 ${iconClassName}`}
        aria-hidden="true"
      />
      <span className={visibleLabel && !avatar ? undefined : "sr-only"}>{label}</span>
    </span>
  );
}
