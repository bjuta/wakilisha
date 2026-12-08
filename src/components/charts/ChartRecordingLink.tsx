import type { MouseEventHandler, ReactNode } from "react";
import { Link } from "react-router-dom";
import { trackUrl } from "@/utils/trackUrl";

const CANONICAL_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function getChartRecordingPath(registryTrackId: string | null | undefined, slug: string | undefined, artistSlugs: string[] = []): string | null {
  if (!registryTrackId || !CANONICAL_UUID.test(registryTrackId) || !slug?.trim() || !artistSlugs[0]?.trim()) return null;
  const path = trackUrl(slug, artistSlugs);
  return /^\/tracks\/[a-z0-9-]+\/[a-z0-9-]+$/.test(path) ? path : null;
}

type ChartRecordingLinkProps = {
  registryTrackId?: string | null;
  slug: string;
  artistSlugs: string[];
  children: ReactNode;
  className?: string;
  onClick?: MouseEventHandler<HTMLElement>;
  inline?: boolean;
};

/**
 * Only an accepted canonical Registry Track may carry a Registry Track link.
 * Source-scoped Chart identities are still visible, but cannot be promoted
 * into a made-up public /tracks route by a slug or entry-ID fallback.
 */
export function ChartRecordingLink({
  registryTrackId,
  slug,
  artistSlugs,
  children,
  className,
  onClick,
  inline = false,
}: ChartRecordingLinkProps) {
  const path = getChartRecordingPath(registryTrackId, slug, artistSlugs);
  if (path) {
    return (
      <Link to={path} className={className} onClick={onClick}>
        {children}
      </Link>
    );
  }

  if (inline) {
    return (
      <span className={className} onClick={onClick}>
        {children}
      </span>
    );
  }

  return (
    <div className={className} onClick={onClick}>
      {children}
    </div>
  );
}
