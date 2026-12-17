import { useState, useEffect, useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import { currentCatalogueScope } from "@/services/publicContent/firstCatalogue";
import type { ModalRelease } from "@/components/design-system/releases/AlbumModal";
import { WkIcon } from "@/components/design-system/Icon";
import {
  loadReleaseCatalogue,
  loadReleaseCatalogueFirstPaint,
  selectReleaseCataloguePage,
  selectReleaseCatalogStats,
  selectReleaseFilterArtists,
  selectReleaseFilterYears,
  getRelease,
  releaseUrl,
  slugify,
  type PublicRelease,
} from "@/services/publicContent/client";
import {
  releaseEmptyStateCopy,
} from "@/services/cultureContext/releaseAdapters";
import { WkSelect } from "@/components/design-system/primitives/Select";

type AlbumPreview = typeof import("@/components/design-system/releases/AlbumModal").AlbumModal;
type Release = PublicRelease;
type SortKey = "newest" | "updated" | "artist" | "title";
type ReleaseTypeFilter = "All" | "Single" | "EP" | "Album";

const ALL = "All";
const INITIAL_LIMIT = 30;
const LOAD_MORE_LIMIT = 20;

function useDebouncedValue<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export default function Releases() {
  const [typeFilter, setTypeFilter] = useState<ReleaseTypeFilter>("All");
  const [yearFilter, setYearFilter] = useState(ALL);
  const [artistFilter, setArtistFilter] = useState(ALL);
  const [searchInput, setSearchInput] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("newest");

  const debouncedSearch = useDebouncedValue(searchInput, 350);

  const [catalogue, setCatalogue] = useState<Release[]>([]);
  const [pageLoading, setPageLoading] = useState(true);
  const [catalogueComplete, setCatalogueComplete] = useState(false);
  const [fullError, setFullError] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [pagination, setPagination] = useState({key: "", limit: INITIAL_LIMIT});

  const [AlbumModal, setAlbumModal] = useState<AlbumPreview | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [modalRelease, setModalRelease] = useState<Release | null>(null);
  const [modalReleaseDetail, setModalReleaseDetail] = useState<ModalRelease | null>(null);

  const [reloadKey, setReloadKey] = useState(0);

  const guideHeading = useRef<HTMLHeadingElement>(null);
  const catalogueHeading = useRef<HTMLHeadingElement>(null);
  const moveTo = (heading: HTMLHeadingElement | null) => {
    heading?.focus({preventScroll: true});
    heading?.scrollIntoView({block: "start", behavior: "auto"});
  };
  const startBrowsing = (type: ReleaseTypeFilter) => {
    setSearchInput(""); setYearFilter(ALL); setArtistFilter(ALL); setSortKey("newest"); setTypeFilter(type);
    moveTo(catalogueHeading.current);
  };

  const loadInitial = () => setReloadKey(prev => prev + 1);
  useEffect(() => {
    let cancelled = false;
    let token: string | null | undefined;
    let frame = 0;
    let secondFrame = 0;
    setPageLoading(true);
    setPageError(null);
    setFullError(false);
    setCatalogueComplete(false);
    setCatalogue([]);
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (token !== undefined && (session?.access_token ?? null) !== token && !cancelled) {
        cancelled = true;
        setCatalogue([]); setPageLoading(true); setCatalogueComplete(false);
        setReloadKey(key => key + 1);
      }
    });
    const first = async () => {
      token = await currentCatalogueScope();
      if (cancelled) return;
      const rows = await loadReleaseCatalogueFirstPaint();
      if (cancelled) return;
      if (await currentCatalogueScope() !== token) throw new Error("Catalogue identity changed.");
      if (cancelled) return;
      setCatalogue(rows);
      setPageLoading(false);
      frame = requestAnimationFrame(() => {
        secondFrame = requestAnimationFrame(() => {
          if (cancelled) return;
          loadReleaseCatalogue().then(async full => {
            if (await currentCatalogueScope() !== token) throw new Error("Catalogue identity changed.");
            if (!cancelled) { setCatalogue(full); setCatalogueComplete(true); }
          }).catch(() => { if (!cancelled) setFullError(true); });
        });
      });
    };
    first().catch(() => {
      if (!cancelled) { setPageError("Could not load releases."); setPageLoading(false); }
    });
    return () => { cancelled = true; listener.subscription.unsubscribe(); cancelAnimationFrame(frame); cancelAnimationFrame(secondFrame); };
  }, [reloadKey]);

  const stats = useMemo(() => selectReleaseCatalogStats(catalogue), [catalogue]);
  const filterArtists = useMemo(() => selectReleaseFilterArtists(catalogue, 30), [catalogue]);
  const filterYears = useMemo(() => selectReleaseFilterYears(catalogue), [catalogue]);
  const featuredReleases = useMemo(() => selectReleaseCataloguePage(catalogue, {offset: 0, limit: 20, sortKey: "newest"}).releases.filter(r => r.artworkUrl && !r.artworkUrl.startsWith("data:image/svg")), [catalogue]);
  const filterKey = JSON.stringify([reloadKey, typeFilter, yearFilter, artistFilter, debouncedSearch, sortKey]);
  // Reset pagination as soon as filters change, with no refetch or skeleton.
  useEffect(() => { setPagination({key: filterKey, limit: INITIAL_LIMIT}); }, [filterKey]);
  const limit = pagination.key === filterKey ? pagination.limit : INITIAL_LIMIT;
  const {releases, totalCount} = useMemo(() => selectReleaseCataloguePage(catalogue, {
    offset: 0, limit, typeFilter: typeFilter === "All" ? undefined : typeFilter,
    yearFilter: yearFilter === ALL ? undefined : yearFilter,
    artistFilter: artistFilter === ALL ? undefined : artistFilter,
    search: debouncedSearch || undefined, sortKey,
  }), [catalogue, limit, typeFilter, yearFilter, artistFilter, debouncedSearch, sortKey]);

  useEffect(() => {
    if (!modalRelease || AlbumModal) return;
    let cancelled = false;
    import("@/components/design-system/releases/AlbumModal").then(({ AlbumModal: Preview }) => {
      if (!cancelled) setAlbumModal(() => Preview);
    }).catch(() => {
      if (!cancelled) setPreviewFailed(true);
    });
    return () => { cancelled = true; };
  }, [modalRelease, AlbumModal]);

  useEffect(() => {
    if (!modalRelease) {
      setModalReleaseDetail(null);
      return;
    }

    setModalReleaseDetail(null);
    const artistSlug = modalRelease.artistSlug || slugify(modalRelease.artist);
    let cancelled = false;

    getRelease(artistSlug, modalRelease.slug).then((detail) => {
      if (cancelled) return;
      if (detail && detail.tracks.length > 0) {
        setModalReleaseDetail({
          slug: detail.slug,
          title: detail.title,
          artist: detail.artist,
          releaseType: detail.releaseType,
          year: detail.year,
          labelName: detail.labelName,
          artworkUrl: detail.artworkUrl,
          trackCount: detail.trackCount,
          tracks: detail.tracks.map((t) => ({
            title: t.title,
            duration: formatDurationSeconds(t.duration),
            artists: t.artist,
            previewUrl: t.previewUrl,
          })),
        });
      } else {
        setModalReleaseDetail(null);
      }
    }).catch(() => {
      if (!cancelled) setModalReleaseDetail(null);
    });

    return () => { cancelled = true; };
  }, [modalRelease]);

  const loadMore = () => setPagination({key: filterKey, limit: limit + LOAD_MORE_LIMIT});

  const releaseTypes: ReleaseTypeFilter[] = useMemo(() => ["All", "Single", "EP", "Album"], []);

  const typeCounts: Record<ReleaseTypeFilter, number> = useMemo(() => ({
    All: stats.total,
    Single: stats.singles,
    EP: stats.eps,
    Album: stats.albums,
  }), [stats]);

  const hasMore = catalogueComplete && releases.length < totalCount && totalCount > 0;
  const showingTo = releases.length;

  const heroRelease = featuredReleases.find(r => r.id === APPROVED_HERO_RELEASE && releaseUrl(r) !== "/releases")
    || featuredReleases.find(r => releaseUrl(r) !== "/releases");

  return (
    <main className="min-h-screen bg-[var(--wk-bg)]">
      <CinematicReleaseHero
        key={heroRelease ? `${heroRelease.id}:${heroRelease.artworkUrl}` : "empty"}
        release={heroRelease}
        onGuide={() => moveTo(guideHeading.current)}
        onBrowse={() => startBrowsing("All")}
      />
      <div className="wk-container-wide px-4 py-8 md:px-6 lg:py-10">
        <ListeningGuide headingRef={guideHeading} releases={featuredReleases} onSelect={startBrowsing} disabled={!catalogueComplete} />
        <section aria-labelledby="release-catalogue-heading" className="mb-6 border-t border-[var(--wk-border)] pt-7">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 ref={catalogueHeading} id="release-catalogue-heading" tabIndex={-1} className="scroll-mt-20 font-[var(--wk-font-display)] text-[clamp(28px,3vw,38px)] font-extrabold leading-tight tracking-[-0.045em] text-[var(--wk-text)]">{typeFilter === "All" ? "All Releases" : typeFilter === "EP" ? "EPs" : `${typeFilter}s`}</h2>
            {!pageLoading && !pageError && <p role="status" className="text-[13px] text-[var(--wk-text-muted)]">{!catalogueComplete ? `Showing ${showingTo} releases${fullError ? "" : " · Loading full catalogue"}` : totalCount > 0 ? `Showing ${showingTo} of ${totalCount}` : "No releases found"}</p>}
          </div>
          <p className="mt-1.5 text-[14px] text-[var(--wk-text-muted)]">Keep looking. There’s always more to hear.</p>
          {fullError && <p role="alert" className="text-sm text-[var(--wk-text)]">Full catalogue unavailable. <button type="button" className="underline" onClick={loadInitial}>Retry</button></p>}
          <div aria-label="Release format" className="my-4 flex flex-wrap items-center gap-1.5">
            {releaseTypes.map((f) => (
              <button type="button" key={f} disabled={!catalogueComplete} aria-pressed={typeFilter === f} onClick={() => setTypeFilter(f)} className={`min-h-11 rounded-full px-4 py-2 text-[13px] font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--wk-brand)] ${typeFilter === f ? "bg-[var(--wk-brand)] text-[var(--wk-brand-on)]" : "border border-[var(--wk-border)] text-[var(--wk-text-muted)] hover:text-[var(--wk-text)]"}`}>
                {f === "All" ? "All" : f === "EP" ? "EPs" : `${f}s`}
                {catalogueComplete && !pageLoading && !pageError && <span className="ml-1 text-[11px]">{typeCounts[f]}</span>}
              </button>
            ))}
          </div>
          <div className="grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
            <label className="col-span-2 block min-w-0 lg:col-span-1">
              <span className="sr-only">Search releases</span>
              <div className="flex min-w-0 items-center gap-2 rounded-xl border border-[var(--wk-border)] bg-[var(--wk-surface)] px-3 py-2.5">
                <WkIcon name="Search" size={16} className="shrink-0 text-[var(--wk-text-faint)]" />
                <input disabled={!catalogueComplete} value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search title, artist, label..." className="min-w-0 w-full bg-transparent text-[16px] text-[var(--wk-text)] outline-none placeholder:text-[var(--wk-text-faint)]" />
                {searchInput && <button type="button" onClick={() => setSearchInput("")} className="shrink-0 text-[var(--wk-text-muted)]" aria-label="Clear search"><WkIcon name="X" size={16} /></button>}
              </div>
            </label>
            <FilterSelect disabled={!catalogueComplete} label="Year" value={yearFilter} options={[ALL, ...filterYears]} onChange={setYearFilter} />
            <FilterSelect disabled={!catalogueComplete} label="Sort" value={sortKey} options={["newest", "updated", "artist", "title"]} onChange={(value) => setSortKey(value as SortKey)} />
            <div className="col-span-2 min-w-0 lg:col-span-1"><FilterSelect disabled={!catalogueComplete} label="Artist" value={artistFilter} options={[ALL, ...filterArtists]} onChange={setArtistFilter} /></div>
          </div>
        </section>
        <section aria-label="Release results" aria-busy={pageLoading}>
          {pageLoading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 md:gap-5">
              {Array.from({ length: INITIAL_LIMIT }).map((_, i) => (
                <div key={i} className="space-y-3">
                  <div className="aspect-square rounded-xl border border-[var(--wk-border)] bg-[var(--wk-surface)] animate-pulse" />
                  <div className="h-3 w-3/4 rounded bg-[var(--wk-surface-raised)] animate-pulse" />
                  <div className="h-3 w-1/2 rounded bg-[var(--wk-surface-raised)] animate-pulse" />
                </div>
              ))}
            </div>
          ) : pageError ? (
            <div className="rounded-2xl border border-[var(--wk-border)] bg-[var(--wk-surface)] p-12 text-center">
              <WkIcon name="Disc3" size={36} className="mx-auto text-[var(--wk-text-faint)]" />
              <p className="mt-4 text-[15px] font-semibold text-[var(--wk-text-muted)]">{pageError}</p>
              <button onClick={loadInitial} className="wk-button wk-button-sm wk-button-primary mt-5 cursor-pointer">
                <i className="ri-refresh-line" /> Retry
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 md:gap-5">
                {releases.map((release) => (
                  <ReleaseArtworkCard
                    key={release.id}
                    release={release}
                    previewPending={!AlbumModal && modalRelease?.id === release.id}
                    previewFailed={previewFailed && modalRelease?.id === release.id}
                    onPreview={() => {
                      setModalReleaseDetail(null);
                      setPreviewFailed(false);
                      setModalRelease(current => current?.id === release.id ? null : release);
                    }}
                  />
                ))}
              </div>

              {hasMore && (
                <div className="mt-10 flex justify-center">
                  <button
                    onClick={loadMore}
                    className="wk-button wk-button-primary cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    <i className="ri-arrow-down-line" /> Load more
                  </button>
                </div>
              )}

              {catalogueComplete && releases.length === 0 && (
                <ReleaseEmptyState onClear={() => { setSearchInput(""); setTypeFilter("All"); setYearFilter(ALL); setArtistFilter(ALL); setSortKey("newest"); }} />
              )}
            </>
          )}
        </section>
      </div>

      {modalRelease && AlbumModal && (
        <AlbumModal
          open
          release={modalReleaseDetail || {
            slug: modalRelease.slug,
            title: modalRelease.title,
            artist: modalRelease.artist,
            releaseType: modalRelease.releaseType,
            year: modalRelease.year,
            labelName: modalRelease.labelName,
            artworkUrl: modalRelease.artworkUrl,
            trackCount: modalRelease.trackCount,
          }}
          onClose={() => { setModalRelease(null); setModalReleaseDetail(null); }}
        />
      )}
    </main>
  );
}

function ReleaseArtworkCard({ release, onPreview, previewPending, previewFailed }: {
  release: Release;
  onPreview: () => void;
  previewPending: boolean;
  previewFailed: boolean;
}) {
  const displayYear = yearValue(release.year);
  const typeLabel = release.releaseType || "Release";
  const href = releaseUrl(release);

  return (
    <div data-wk-release-card className="group flex min-w-0 flex-col">
      <div className="relative mb-3">
      <Link to={href} className="relative block aspect-square rounded-xl overflow-hidden bg-[var(--wk-bg)] border border-[var(--wk-border)]">
        <ReleaseArtworkImage release={release} />
        <div className="absolute top-2.5 left-2.5">
          <span className="inline-flex items-center rounded-full bg-black/50 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-[0.12em] text-white backdrop-blur-sm">
            {typeLabel}
          </span>
        </div>
        {release.trackCount !== undefined && release.trackCount > 0 && (
          <div className="absolute bottom-2.5 right-2.5">
            <span className="inline-flex items-center rounded-full bg-black/50 px-2 py-0.5 text-[9px] font-bold text-white/80 backdrop-blur-sm">
              {release.trackCount} {release.trackCount === 1 ? "track" : "tracks"}
            </span>
          </div>
        )}
      </Link>
        {release.trackCount > 1 && (
          <button type="button" aria-label={previewPending ? `Close preview of ${release.title}` : `Look inside ${release.title}`} onClick={onPreview} className="absolute left-2.5 bottom-2.5 inline-flex min-h-10 min-w-10 items-center justify-center gap-1 rounded-full bg-black/80 px-2.5 text-white hover:bg-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
            {previewPending ? "×" : <WkIcon name="Eye" size={15} />}
          </button>
        )}
      </div>

      {previewPending && (
        <p role="status" className="mb-1 text-xs text-[var(--wk-text-muted)]">
          {previewFailed ? <>Preview unavailable. <Link className="underline" to={href}>Open release</Link></> : "Loading preview…"}
        </p>
      )}
      <Link to={href} className="text-[13px] font-extrabold text-[var(--wk-text)] group-hover:text-[var(--wk-brand)] transition-colors leading-tight truncate">
        {release.title}
      </Link>
      <div className="text-[12px] font-bold text-[var(--wk-text)] truncate mt-0.5">
        {release.artist}{displayYear ? ` \u00b7 ${displayYear}` : ""}
      </div>
    </div>
  );
}

function ReleaseEmptyState({ onClear }: { onClear: () => void }) {
  const empty = releaseEmptyStateCopy(true);
  return (
    <div className="rounded-2xl border border-dashed border-[var(--wk-border)] p-20 text-center">
      <WkIcon name="Disc3" size={36} className="mx-auto text-[var(--wk-text-faint)]" />
      <h3 className="mt-4 text-[20px] font-black text-[var(--wk-text)]">{empty.title}</h3>
      <p className="mx-auto mt-2 max-w-md text-[14px] font-semibold leading-relaxed text-[var(--wk-text-muted)]">
        {empty.body}
      </p>
      <button
        onClick={onClear}
        className="wk-button wk-button-sm wk-button-primary mt-5 cursor-pointer"
      >
        {empty.action}
      </button>
    </div>
  );
}

function ReleaseArtworkImage({ release }: { release: Release }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [release.artworkUrl]);

  if (release.artworkUrl && !failed) {
    return (
      <img
        src={release.artworkUrl}
        alt={release.title}
        loading="lazy"
        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
        onError={() => setFailed(true)}
      />
    );
  }

  const initial = (release.title || "W").trim()[0]?.toUpperCase() || "W";
  return (
    <div className="relative flex h-full w-full flex-col justify-between overflow-hidden bg-[linear-gradient(135deg,#f7f9f1_0%,#dfe8d6_54%,#7fa64a_100%)] p-4 text-[#101510]">
      <div className="absolute -right-8 -top-8 h-24 w-24 rounded-full bg-white/25" />
      <div className="absolute -bottom-10 -left-10 h-32 w-32 rounded-full bg-black/10" />
      <div className="relative z-10 text-[9px] font-black uppercase tracking-[0.28em] text-[#30451f]">WAKILISHA</div>
      <div className="relative z-10">
        <div className="mb-2 text-[44px] font-black leading-none tracking-[-0.08em]">{initial}</div>
        <div className="line-clamp-2 text-[13px] font-black leading-[0.95] tracking-[-0.04em]">{release.title}</div>
      </div>
    </div>
  );
}

const APPROVED_HERO_RELEASE = "d61991ac-3a79-5334-833e-7d6e2dde5d8e";
const FORMAT_GUIDES = [
  { type: "Single", label: "Singles", title: "A Song to Start With", description: "Start with one track. Follow the artist if it stays with you." },
  { type: "EP", label: "EPs", title: "A Little More Time", description: "A shorter release, with room to hear more of an artist’s sound." },
  { type: "Album", label: "Albums", title: "Stay for the Record", description: "Spend time with a collection of songs at your own pace." },
] as const;

const DEFAULT_HERO_COLOR = "20,37,28";

// Read a bounded sample of the actual cover, favouring its dominant chromatic
// midtone over black, white and isolated highlights. All output channels stay
// below 59 to preserve the existing light typography and controls.
function sampleArtworkAtmosphere(image: HTMLImageElement): string | null {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 48;
    const ctx = canvas.getContext("2d", {willReadFrequently: true});
    if (!ctx) return null;
    ctx.drawImage(image, 0, 0, 48, 48);
    const pixels = ctx.getImageData(0, 0, 48, 48).data;
    const bins = Array.from({length: 12}, () => ({weight: 0, r: 0, g: 0, b: 0}));
    const neutral = {weight: 0, r: 0, g: 0, b: 0};
    for (let i = 0; i < pixels.length; i += 4) {
      const [r, g, b, a] = [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]];
      const hi = Math.max(r, g, b), lo = Math.min(r, g, b), chroma = hi - lo;
      if (a < 192 || hi < 38 || lo > 230) continue;
      neutral.weight++; neutral.r += r; neutral.g += g; neutral.b += b;
      if (chroma < 24 || chroma / hi < 0.18) continue;
      const hue = (hi === r ? (g - b) / chroma : hi === g ? 2 + (b - r) / chroma : 4 + (r - g) / chroma) * 60;
      const bin = bins[Math.floor(((hue + 360) % 360) / 30)];
      const weight = chroma / hi;
      bin.weight += weight; bin.r += r * weight; bin.g += g * weight; bin.b += b * weight;
    }
    const strongest = bins.reduce((best, bin) => bin.weight > best.weight ? bin : best);
    // A handful of coloured pixels should not recolour a monochrome cover.
    const chosen = strongest.weight >= Math.max(12, neutral.weight * 0.035) ? strongest : neutral;
    if (!chosen.weight) return null;
    const rgb = [chosen.r, chosen.g, chosen.b].map(value => value / chosen.weight);
    const scale = 48 / Math.max(48, ...rgb);
    return rgb.map(value => Math.round(10 + value * scale)).join(",");
  } catch {
    // Canvas reads may be blocked by the artwork host's CORS policy.
    return null;
  }
}

function loadArtworkAtmosphere(url: string, onColor: (color: string) => void) {
  const image = new Image();
  let active = true;
  image.crossOrigin = "anonymous";
  image.onload = () => {
    const color = sampleArtworkAtmosphere(image);
    if (active && color) onColor(color);
  };
  // Keep the original visible artwork independent of this optional read.
  image.onerror = () => {};
  image.src = url;
  return () => { active = false; image.onload = null; image.onerror = null; };
}

function CinematicReleaseHero({ release, onGuide, onBrowse }: {
  release?: Release;
  onGuide: () => void;
  onBrowse: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const artworkUrl = release?.artworkUrl;
  const [sampled, setSampled] = useState<{url: string; color: string} | null>(null);
  useEffect(() => {
    if (!artworkUrl || failed) return;
    return loadArtworkAtmosphere(artworkUrl, color => setSampled({url: artworkUrl, color}));
  }, [artworkUrl, failed]);
  const hasArt = Boolean(artworkUrl) && !failed;
  const heroColor = hasArt && sampled && sampled.url === artworkUrl ? sampled.color : DEFAULT_HERO_COLOR;
  const tint = (alpha: number) => `rgba(${heroColor},${alpha})`;
  return (
    <section data-wk-release-hero style={{backgroundColor: `rgb(${heroColor})`}} className="relative isolate overflow-hidden bg-[#14251c] text-[#f7f6ef] lg:flex lg:min-h-[435px] lg:items-center">
      <div className="relative z-10 min-w-0 px-5 pt-24 pb-5 sm:px-8 lg:w-full lg:px-[3.5%] lg:pb-16 lg:pt-24">
        <div className="lg:max-w-[54%]">
          <h1 className="font-[var(--wk-font-display)] text-[clamp(40px,11vw,64px)] font-extrabold leading-[0.98] tracking-[-0.065em] text-[#f7f6ef] lg:text-[clamp(48px,5.2vw,88px)]">One record leads to another.</h1>
          <p className="mt-5 max-w-[470px] text-[15px] leading-relaxed text-[#d2ded0] md:text-[17px]">Start with a song you know, or an artist you’ve never heard. Find something worth coming back to.</p>
          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            <button type="button" onClick={onGuide} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#dceab7] px-4 py-3 text-[13px] font-bold text-[#20331d] hover:bg-[#eff5db] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
              Find Your Starting Point <WkIcon name="ArrowRight" size={17} />
            </button>
            <button type="button" onClick={onBrowse} className="min-h-11 rounded-full border border-[#a3b3a0] px-4 py-3 text-[13px] font-bold text-[#f7f6ef] hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">Browse All Releases</button>
          </div>
        </div>
      </div>
      {release && (
        <div data-wk-release-hero-art className={`relative min-w-0 ${hasArt ? "h-[285px] sm:h-[360px]" : "h-[112px]"} lg:absolute lg:inset-y-0 lg:right-0 lg:h-auto lg:w-[62%]`}>
          {hasArt && (
            <>
              <img src={release.artworkUrl} alt="" fetchPriority="high" className="absolute inset-0 h-full w-full object-cover object-[50%_38%]" onError={() => setFailed(true)} />
              <div aria-hidden="true" className="absolute inset-0 lg:hidden" style={{background: `linear-gradient(180deg,${tint(1)} 0%,${tint(.68)} 17%,transparent 45%,${tint(.35)} 100%)`}} />
              <div aria-hidden="true" className="absolute inset-0 hidden lg:block" style={{background: `linear-gradient(90deg,${tint(1)} 0%,${tint(.96)} 11%,${tint(.68)} 33%,${tint(.07)} 72%),linear-gradient(0deg,${tint(.58)},transparent 30%)`}} />
            </>
          )}
          <Link data-wk-release-hero-link to={releaseUrl(release)} style={{boxShadow: `0 12px 32px ${tint(.75)}`}} className="absolute z-20 inset-x-5 bottom-5 flex min-w-0 items-center gap-3 rounded-md bg-[#132017] px-3 py-3 text-left text-white shadow-lg hover:bg-[#213329] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white lg:left-auto lg:right-[5.5%] lg:bottom-7 lg:max-w-[390px]">
            <div className="h-14 w-14 shrink-0 overflow-hidden rounded-sm"><ReleaseArtworkImage key={release.id} release={release} /></div>
            <span className="min-w-0 flex-1"><strong className="block break-words text-[14px] leading-tight">{release.title}</strong><span className="mt-1 block break-words text-[12px] text-[#c2cdbb]">{release.artist} · {release.releaseType}</span></span>
            <WkIcon name="ArrowRight" size={18} className="shrink-0" />
          </Link>
        </div>
      )}
    </section>
  );
}

function ListeningGuide({ headingRef, releases, onSelect, disabled }: {
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  releases: Release[];
  onSelect: (type: ReleaseTypeFilter) => void;
  disabled: boolean;
}) {
  return (
    <section aria-labelledby="release-guide-heading" className="mb-10">
      <h2 ref={headingRef} id="release-guide-heading" tabIndex={-1} className="scroll-mt-20 font-[var(--wk-font-display)] text-[clamp(28px,3vw,38px)] font-extrabold leading-tight tracking-[-0.045em] text-[var(--wk-text)]">How Do You Want to Listen?</h2>
      <p className="mt-1.5 text-[14px] leading-relaxed text-[var(--wk-text-muted)]">Three ways into the music. Start wherever you like.</p>
      <div className="mt-5 grid min-w-0 gap-3 md:grid-cols-3">
        {FORMAT_GUIDES.map(({type, label, title, description}) => {
          const example = releases.find(release => release.releaseType === type);
          return (
            <button key={type} type="button" disabled={disabled} aria-label={`Browse ${label}`} onClick={() => onSelect(type)} className="group grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-[var(--wk-border)] bg-[var(--wk-surface)] p-4 text-left transition-colors hover:border-[var(--wk-brand)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--wk-brand)] md:flex md:flex-col md:items-stretch md:gap-0 md:p-5">
              <div className="min-w-0 flex-1">
                <div className="mb-2 flex items-center justify-between gap-2 text-[12px] font-bold text-[var(--wk-brand)]"><span>{label}</span><WkIcon name="ArrowRight" size={16} className="shrink-0" /></div>
                <h3 className="text-[20px] font-extrabold leading-tight tracking-[-0.035em] text-[var(--wk-text)] md:text-[24px]">{title}</h3>
                <p className="mt-2 text-[13px] leading-relaxed text-[var(--wk-text-muted)]">{description}</p>
              </div>
              {example && (
                <div className="flex min-w-0 items-center gap-3 md:mt-4 md:border-t md:border-[var(--wk-border)] md:pt-3">
                  <div className="h-[66px] w-[66px] shrink-0 overflow-hidden rounded-md md:h-12 md:w-12"><ReleaseArtworkImage release={example} /></div>
                  <div className="hidden min-w-0 md:block"><span className="block break-words text-[12px] font-bold text-[var(--wk-text)]">{example.title}</span><span className="block break-words text-[12px] text-[var(--wk-text-muted)]">{example.artist}</span></div>
                </div>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function FilterSelect({ label, value, options, onChange, disabled }: { disabled: boolean; label: string; value: string; options: string[]; onChange: (value: string) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-extrabold uppercase tracking-[0.16em] text-[var(--wk-text-faint)]">{label}</span>
      <WkSelect
        ariaLabel={label}
        disabled={disabled}
        value={value}
        onChange={(value) => onChange(value)}
        triggerClassName="w-full rounded-xl border border-[var(--wk-border)] bg-[var(--wk-bg)] px-3 py-2.5 text-[13px] font-bold text-[var(--wk-text)] outline-none cursor-pointer"
      >
        {options.map((option) => (
          <option key={option} value={option}>{optionLabel(option)}</option>
        ))}
      </WkSelect>
    </label>
  );
}


function yearValue(value: string): string {
  if (!value || value === "Unknown year") return "";
  return value.match(/\d{4}/)?.[0] || "";
}

function optionLabel(value: string): string {
  if (value === "newest") return "Newest";
  if (value === "updated") return "Recently updated";
  if (value === "artist") return "Artist A-Z";
  if (value === "title") return "Title A-Z";
  return value;
}

function formatDurationSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  const whole = Math.round(seconds);
  const min = Math.floor(whole / 60);
  const sec = whole % 60;
  return `${min}:${String(sec).padStart(2, "0")}`;
}