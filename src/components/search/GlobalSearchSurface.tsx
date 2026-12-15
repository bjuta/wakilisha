import { ArtistVerificationMark } from "@/components/design-system/registry/ArtistVerificationMark";
import { useArtistVerification } from "@/hooks/useArtistVerification";
import {
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Link,
  useNavigate,
} from "react-router-dom";
import { WkIcon } from "@/components/design-system/Icon";
import { usePlayer } from "@/context/PlayerContext";
import {
  usePublicRegistrySearch,
} from "@/hooks/usePublicRegistrySearch";

export function GlobalSearchSurface({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const { playTrack } = usePlayer();
  const [query, setQuery] = useState("");
  const {
    artists: artistResults,
    tracks: trackResults,
    loading: searchLoading,
  } = usePublicRegistrySearch(
    query,
    {
      enabled: open,
      debounceMs: 120,
      limits: {
        artist: 5,
        track: 6,
        release: 0,
        genre: 0,
        label: 0,
      },
    },
  );
  const verifiedArtists = useArtistVerification(open ? artistResults.map(artist => artist.id) : []);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;

    const frame = window.requestAnimationFrame(
      () => inputRef.current?.focus(),
    );
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  const normalized = query.trim().toLowerCase();

  if (!open) return null;

  const openAllResults = () => {
    const q = query.trim();
    if (!q) return;

    onClose();
    navigate(`/search?q=${encodeURIComponent(q)}`);
  };

  return (
    <div
      className="fixed inset-0 z-[150] bg-black/55 p-4 backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search WAKILISHA"
        className="mx-auto mt-[7vh] w-full max-w-[760px] overflow-hidden rounded-2xl border border-[var(--wk-border)] bg-[var(--wk-surface)] shadow-2xl"
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            openAllResults();
          }}
          className={[
            "flex items-center gap-3 px-4 py-3",
            normalized ? "border-b border-[var(--wk-border)]" : "",
          ].join(" ")}
        >
          <WkIcon
            name="Search"
            size={18}
            className="text-[var(--wk-text-faint)]"
          />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search artists, tracks, releases, scenes…"
            className="min-w-0 flex-1 bg-transparent text-[15px] font-semibold text-[var(--wk-text)] outline-none placeholder:text-[var(--wk-text-faint)]"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Search"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--wk-text-faint)] hover:bg-[var(--wk-surface-raised)] hover:text-[var(--wk-text)]"
          >
            <WkIcon name="X" size={16} />
          </button>
        </form>

        {normalized ? (
          <>
            <div className="max-h-[68vh] overflow-y-auto p-3">
              {artistResults.length ? (
                <section className="p-2">
                  <h2 className="px-2 text-[10px] font-black uppercase tracking-[0.14em] text-[var(--wk-text-faint)]">
                    Artists
                  </h2>
                  <div className="mt-2 space-y-1">
                    {artistResults.map((artist) => (
                      <Link
                        key={artist.id}
                        to={`/artists/${artist.slug}`}
                        onClick={onClose}
                        className="flex items-center gap-3 rounded-xl px-3 py-2 hover:bg-[var(--wk-surface-raised)]"
                      >
                        <div className="relative h-9 w-9 shrink-0">
                        <div className="h-full w-full overflow-hidden rounded-full bg-[var(--wk-bg-subtle)]">
                          {artist.imageUrl ? (
                            <img
                              src={artist.imageUrl}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          ) : null}
                        </div>
                        <ArtistVerificationMark official={verifiedArtists.has(artist.id)} placement="avatar" size={13} />
                        </div>
                        <span className="min-w-0 flex-1 truncate text-sm font-bold text-[var(--wk-text)]">
                          {artist.name}
                        </span>
                      </Link>
                    ))}
                  </div>
                </section>
              ) : null}

              {trackResults.length ? (
                <section className="p-2">
                  <h2 className="px-2 text-[10px] font-black uppercase tracking-[0.14em] text-[var(--wk-text-faint)]">
                    Tracks
                  </h2>
                  <div className="mt-2 space-y-1">
                    {trackResults.map((track) => (
                      <button
                        key={track.id}
                        type="button"
                        disabled={!track.previewUrl}
                        onClick={() => {
                          const playable = {
                            id: track.slug,
                            registryTrackId: track.id,
                            title: track.title,
                            artist: track.artist,
                            artworkUrl: track.artworkUrl,
                            isPlayable: Boolean(track.previewUrl),
                            previewUrl: track.previewUrl ?? undefined,
                            playbackEngine: "audio" as const,
                            source: "WAKILISHA",
                            artistSlug: track.artistSlug || undefined,
                            trackSlug: track.slug,
                          };

                          playTrack(
                            playable,
                            [playable],
                            {
                              pageType: "search",
                              entityType: "track",
                              entitySlug: track.slug,
                              sourceSection: "global_search",
                            },
                          );
                          onClose();
                        }}
                        className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-[var(--wk-surface-raised)] disabled:opacity-45"
                      >
                        <div className="h-10 w-10 overflow-hidden rounded-lg bg-[var(--wk-bg-subtle)]">
                          {track.artworkUrl ? (
                            <img
                              src={track.artworkUrl}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          ) : null}
                        </div>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-bold text-[var(--wk-text)]">
                            {track.title}
                          </span>
                          <span className="block truncate text-xs text-[var(--wk-text-muted)]">
                            {track.artist}
                          </span>
                        </span>
                        <WkIcon
                          name="Play"
                          size={15}
                          className="text-[var(--wk-brand)]"
                        />
                      </button>
                    ))}
                  </div>
                </section>
              ) : null}

              {searchLoading && !artistResults.length && !trackResults.length ? (
                <div className="px-4 py-8 text-center text-sm text-[var(--wk-text-muted)]">
                  Searching WAKILISHA…
                </div>
              ) : null}

              {!searchLoading && !artistResults.length && !trackResults.length ? (
                <div className="px-4 py-8 text-center text-sm text-[var(--wk-text-muted)]">
                  No quick matches.
                </div>
              ) : null}
            </div>

            <div className="border-t border-[var(--wk-border)] p-3">
              <button
                type="button"
                onClick={openAllResults}
                className="wk-button wk-button-primary wk-button-sm w-full justify-center"
              >
                See All Results
              </button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
