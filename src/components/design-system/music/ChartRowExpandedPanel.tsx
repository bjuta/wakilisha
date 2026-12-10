import { useMemo } from "react";
import { ChartMovement } from "@/components/design-system/music/ChartMovement";
import { Link } from "react-router-dom";
import { AddToPlaylistButton } from "@/components/playlists/AddToPlaylistButton";
import { getChartRecordingPath } from "@/components/charts/ChartRecordingLink";

export interface ChartRowExpandedPanelProps {
  rank: number;
  slug?: string;
  registryTrackId?: string | null;
  trackTitle: string;
  artistNames: string[];
  artistSlugs?: string[];
  peakPosition: number;
  weeksOnChart: number;
  recordingGoverned?: boolean;
  comparisonAvailable?: boolean;
  movement?: "up" | "down" | "same" | "new" | "re_entry";
  movementAmount?: number | null;
  previousRank?: number | null;
  duration?: number;
  genre?: string | null;
  score?: number;
  onDiscuss?: () => void;
}

function formatDuration(secs: number): string {
  const minutes = Math.floor(secs / 60);
  const seconds = secs % 60;

  return `${minutes}:${seconds
    .toString()
    .padStart(2, "0")}`;
}

function PerformanceStat({
  label,
  value,
  context,
}: {
  label: string;
  value: React.ReactNode;
  context?: string;
}) {
  return (
    <div className="min-w-0 rounded-xl bg-[var(--wk-surface)] px-3 py-3">
      <div className="text-[9px] font-black uppercase tracking-[0.14em] text-[var(--wk-text-faint)]">
        {label}
      </div>

      <div className="mt-1 text-[20px] font-black leading-none text-[var(--wk-text)]">
        {value}
      </div>

      {context && (
        <div className="mt-1.5 text-[10px] leading-[1.35] text-[var(--wk-text-muted)]">
          {context}
        </div>
      )}
    </div>
  );
}

export function ChartRowExpandedPanel({
  rank,
  slug,
  registryTrackId,
  trackTitle,
  artistNames,
  artistSlugs = [],
  peakPosition,
  weeksOnChart,
  recordingGoverned,
  comparisonAvailable,
  movement,
  movementAmount,
  previousRank,
  duration,
  genre,
  onDiscuss,
}: ChartRowExpandedPanelProps) {
  const recordingPath = getChartRecordingPath(registryTrackId, slug, artistSlugs);
  const isAtBestPosition =
    peakPosition === rank;

  const artists = useMemo(
    () =>
      artistNames.map(
        (name, index) => ({
          name,
          slug:
            artistSlugs[index]
            ?? null,
        }),
      ),
    [
      artistNames,
      artistSlugs,
    ],
  );

  const previousPosition =
    comparisonAvailable === false ? "Not comparable" :
    movement === "new" || movement === "re_entry"
      ? (recordingGoverned || movement === "re_entry" ? "Not in prior edition" : "First Week")
      : previousRank
        ? `#${previousRank}`
        : "Not Available";

  return (
    <div className="overflow-hidden">
      <div className="mx-3 mb-3 rounded-xl border border-[var(--wk-divider)] bg-[var(--wk-surface-raised)]/60 px-4 py-4">
        <section>
          <div className="mb-3">
            <div className="text-[10px] font-black uppercase tracking-[0.16em] text-[var(--wk-text-faint)]">
              Chart Performance
            </div>

            <div className="mt-1 text-[11px] leading-[1.45] text-[var(--wk-text-muted)]">
              How this track is moving across published editions.
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            <PerformanceStat
              label="Current Position"
              value={`#${rank}`}
              context="Where the track sits in this edition."
            />

            <PerformanceStat
              label="Best Position"
              value={`#${peakPosition}`}
              context={
                isAtBestPosition
                  ? "Currently at its highest position on this chart."
                  : "Highest position reached on this chart."
              }
            />

            <PerformanceStat
              label={recordingGoverned ? "Editions Charted" : "Weeks On Chart"}
              value={`${weeksOnChart}`}
              context={
                weeksOnChart === 1
                  ? "First published edition in this run."
                  : "Published editions in this chart run."
              }
            />

            <PerformanceStat
              label="Movement"
              value={
                <ChartMovement size="detail" movement={movement} movementAmount={movementAmount} comparisonAvailable={comparisonAvailable} />
              }
              context={comparisonAvailable === false ? "No comparable previous edition." : "Change from the previous published edition."}
            />

            <PerformanceStat
              label="Previous Position"
              value={previousPosition}
              context={comparisonAvailable === false ? "No comparable previous edition." : "The track's position in the prior edition."}
            />
          </div>
        </section>

        <section className="mt-4 border-t border-[var(--wk-divider)] pt-4">
          <div className="mb-2 text-[9px] font-black uppercase tracking-[0.14em] text-[var(--wk-text-faint)]">
            Track Details
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {artists.map(
                ({
                  name,
                  slug: artistSlug,
                }) =>
                  artistSlug ? (
                    <Link
                      key={artistSlug}
                      to={`/artists/${artistSlug}`}
                      onClick={(event) =>
                        event.stopPropagation()
                      }
                      className="flex items-center gap-1 rounded-full border border-[var(--wk-border)] bg-[var(--wk-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--wk-text)] transition-colors hover:border-[var(--wk-brand)]/40 hover:bg-[var(--wk-brand-soft)] hover:text-[var(--wk-brand)]"
                    >
                      {name}
                      <i className="ri-arrow-right-up-line text-[10px]" />
                    </Link>
                  ) : (
                    <span
                      key={name}
                      className="flex items-center rounded-full border border-[var(--wk-border)] bg-[var(--wk-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--wk-text-muted)]"
                    >
                      {name}
                    </span>
                  ),
              )}

              {genre && (
                <span className="rounded-full border border-[var(--wk-brand)]/25 bg-[var(--wk-brand-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--wk-brand)]">
                  {genre}
                </span>
              )}

              {duration !== undefined
                && duration > 0 && (
                  <span className="rounded-full border border-[var(--wk-border)] bg-[var(--wk-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--wk-text-muted)]">
                    {formatDuration(duration)}
                  </span>
                )}
            </div>

            {registryTrackId ? (
              <AddToPlaylistButton
                trackId={registryTrackId}
                trackTitle={trackTitle}
                compact
              />
            ) : null}
            {recordingPath && (
              <Link
                to={recordingPath}
                onClick={(event) =>
                  event.stopPropagation()
                }
                className="flex items-center gap-1 text-[11px] font-bold text-[var(--wk-brand)] transition-opacity hover:opacity-70"
              >
                View Track
                <i className="ri-arrow-right-line text-[10px]" />
              </Link>
            )}
          </div>
        </section>

        {onDiscuss && (
          <section className="mt-4 border-t border-[var(--wk-divider)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[9px] font-black uppercase tracking-[0.14em] text-[var(--wk-text-faint)]">
                  Community
                </div>

                <div className="mt-1 text-[11px] leading-[1.45] text-[var(--wk-text-muted)]">
                  Add context, reactions, or perspective to this chart position.
                </div>
              </div>

              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onDiscuss();
                }}
                className="inline-flex min-h-9 items-center gap-2 rounded-full border border-[var(--wk-brand)]/25 bg-[var(--wk-brand-soft)] px-3.5 py-2 text-[11px] font-black text-[var(--wk-brand)] transition-colors hover:border-[var(--wk-brand)]/45"
              >
                <i className="ri-chat-1-line text-[14px]" />
                Discuss Entry
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
