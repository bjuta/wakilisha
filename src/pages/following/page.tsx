import { ArtistVerificationMark } from "@/components/design-system/registry/ArtistVerificationMark";
import { useArtistVerification } from "@/hooks/useArtistVerification";
import { followingArtistActorIds, isVerifiedArtistActor, isVerifiedFollowingActor } from "@/services/artists/postVerification";
import "@/styles/wakilisha-workbook-p1-p11-authority.css";
import "@/styles/wakilisha-workbook-surface-fidelity.css";
import "@/styles/wakilisha-social-workbook-p6-p8.css";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link } from "react-router-dom";
import { GuestFollowingPicker } from "@/components/feature/community/GuestFollowingPicker";
import {
  claimGuestFollowIntent,
  clearGuestFollowingDraft,
} from "@/services/community/guestFollowIntent";
import { MetaTags } from "@/components/seo/MetaTags";
import { PostComposer } from "@/components/community/PostComposer";
import { PostActions } from "@/components/community/PostActions";
import { WkIcon } from "@/components/design-system/Icon";
import { PostBody } from "@/components/community/PostBody";
import { QuotedPostCard } from "@/components/community/QuotedPostCard";
import { PostLinkAttachment } from "@/components/community/PostLinkAttachment";
import { PostTrackAttachment } from "@/components/community/PostTrackAttachment";
import { PlaylistCoverPresentation } from "@/components/media/PlaylistCoverPresentation";
import { Ch19GradientImage } from "@/components/media/Ch19GradientImage";
import {
  CommunityReactionPicker,
} from "@/components/feature/community/CommunityReactionPicker";
import {
  SharePopover,
  ShareSheet,
  type ShareObject,
} from "@/components/design-system/share/ShareSheet";
import { useAuthUser } from "@/hooks/useAuthUser";
import { usePostInteractionState } from "@/hooks/usePostInteractionState";
import {
  followingFeedCursorFrom,
  getFollowingFeed,
  getReactionStateForPublicTargets,
  getUserFollowing,
  getUserSaves,
  reactToTarget,
  setSavedState,
  type CommunityPublicReactionState,
  type FollowingFeedItem,
  type FollowingFeedReason,
  type CommunityPost,
  type PostActor,
  type ReactionType,
} from "@/services/community";
import type {
  FollowingPresentationItem,
} from "@/services/community/followingPresentation";

const PAGE_SIZE = 12;
const PUBLIC_ORIGIN = "https://wakilisha.africa";

type MatureFollow =
  FollowingPresentationItem & {
    targetType: "person" | "artist";
  };

type ActivitySubject = {
  key: string;
  targetId?: string;
  targetType: "person" | "artist";
  title: string;
  imageUrl: string | null;
  canonicalPath: string;
};

type ActivityAnchor =
  ActivitySubject & {
    count: number;
  };

function asRecord(
  value: unknown,
): Record<string, unknown> | null {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return null;
  }

  return value as Record<string, unknown>;
}

function readString(
  record: Record<string, unknown>,
  key: string,
): string | null {
  const value = record[key];

  if (typeof value !== "string") {
    return null;
  }

  const clean = value.trim();
  return clean || null;
}

function subjectKey(
  type: "person" | "artist",
  id: string,
): string {
  return `${type}:${id}`;
}

function itemKey(
  item: FollowingFeedItem,
): string {
  return `${item.itemType}:${item.itemId}`;
}

function toggleReactionState(
  state: CommunityPublicReactionState,
  reactionType: ReactionType,
): CommunityPublicReactionState {
  const existing =
    state.reactions.find(
      (reaction) =>
        reaction.reactionType === reactionType,
    );

  const nextViewerReacted =
    !existing?.viewerReacted;

  const delta =
    nextViewerReacted
      ? 1
      : -1;

  const nextReactions =
    existing
      ? state.reactions.map(
          (reaction) =>
            reaction.reactionType === reactionType
              ? {
                  ...reaction,
                  count:
                    Math.max(
                      0,
                      reaction.count + delta,
                    ),
                  viewerReacted:
                    nextViewerReacted,
                }
              : reaction,
        )
      : [
          ...state.reactions,
          {
            reactionType,
            count: 1,
            viewerReacted: true,
          },
        ];

  return {
    ...state,
    reactionCount:
      Math.max(
        0,
        state.reactionCount + delta,
      ),
    reactions:
      nextReactions
        .filter(
          (reaction) =>
            reaction.count > 0,
        )
        .sort(
          (left, right) =>
            right.count - left.count
            || left.reactionType.localeCompare(
              right.reactionType,
            ),
        ),
  };
}

function itemSlug(
  item: FollowingFeedItem,
): string {
  const segments =
    item.canonicalPath
      .split("/")
      .filter(Boolean);

  return (
    segments[segments.length - 1] ||
    item.itemKey
  );
}

function titleFromSlug(
  slug: string | null,
  fallback: string,
): string {
  if (!slug) {
    return fallback;
  }

  return slug
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(
      /\b\w/g,
      (character) =>
        character.toUpperCase(),
    ) || fallback;
}

function fallbackSubject(
  reason: FollowingFeedReason,
): ActivitySubject {
  const title =
    titleFromSlug(
      reason.targetSlug,
      reason.targetType === "person"
        ? "Person you follow"
        : "Artist you follow",
    );

  return {
    key:
      subjectKey(
        reason.targetType,
        reason.targetId,
      ),
    targetType:
      reason.targetType,
    targetId: reason.targetId,
    title,
    imageUrl: null,
    canonicalPath:
      reason.targetSlug
        ? reason.targetType === "person"
          ? `/people/${reason.targetSlug}`
          : `/artists/${reason.targetSlug}`
        : "#",
  };
}

function formatPublishedAt(
  publishedAt: string,
): string {
  const date =
    new Date(publishedAt);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return date.toLocaleDateString(
    "en-GB",
    {
      day: "numeric",
      month: "short",
      year:
        date.getFullYear() ===
        new Date().getFullYear()
          ? undefined
          : "numeric",
    },
  );
}

function activityLabel(
  item: FollowingFeedItem,
): string {
  if (item.repostActor) {
    return "Repost";
  }

  if (item.itemType === "article") {
    return "WAKILISHA Article";
  }

  if (item.itemType === "playlist") {
    return "WAKILISHA Playlist";
  }

  if (item.itemType === "artist_update") {
    return "Artist Update";
  }

  if (item.itemType === "post") {
    return "Post";
  }

  return "Release";
}

function readSavedKeys(
  rows: unknown[],
): Set<string> {
  const keys =
    rows.flatMap(
      (row) => {
        const record =
          asRecord(row);

        if (!record) {
          return [];
        }

        const type =
          readString(
            record,
            "entity_type",
          );

        const id =
          readString(
            record,
            "entity_id",
          );

        if (
          !type ||
          !id
        ) {
          return [];
        }

        return [
          `${type}:${id}`,
        ];
      },
    );

  return new Set(keys);
}

function initials(
  title: string,
): string {
  return title
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(
      (word) =>
        word[0]?.toUpperCase() || "",
    )
    .join("") || "WK";
}

function ActivitySubjectAvatar({
  subject,
}: {
  subject: ActivitySubject;
}) {
  if (subject.imageUrl) {
    return (
      <img
        src={subject.imageUrl}
        alt=""
        className="h-11 w-11 rounded-full object-cover md:h-12 md:w-12"
      />
    );
  }

  return (
    <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--wk-brand-soft)] text-[12px] font-black text-[var(--wk-brand)] md:h-12 md:w-12">
      {initials(subject.title)}
    </div>
  );
}

function ActivityAnchorAvatar({
  subject,
  active,
}: {
  subject: ActivityAnchor;
  active: boolean;
}) {
  return (
    <div
      className={`relative rounded-full p-[3px] transition-colors ${
        active
          ? "bg-[var(--wk-brand)]"
          : "bg-[var(--wk-border)]"
      }`}
    >
      <div className="rounded-full bg-[var(--wk-bg)] p-[2px]">
        {subject.imageUrl ? (
          <img
            src={subject.imageUrl}
            alt=""
            className="h-14 w-14 rounded-full object-cover md:h-[60px] md:w-[60px]"
          />
        ) : (
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--wk-brand-soft)] text-[12px] font-black text-[var(--wk-brand)] md:h-[60px] md:w-[60px]">
            {initials(subject.title)}
          </div>
        )}
      </div>

      {subject.count > 1 && (
        <span className="absolute -bottom-0.5 -right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-[var(--wk-bg)] bg-[var(--wk-text)] px-1 text-[9px] font-black text-[var(--wk-bg)]">
          {subject.count}
        </span>
      )}
    </div>
  );
}

function followingPostFromItem(
  item: FollowingFeedItem,
  subjectLookup: Map<
    string,
    MatureFollow
  >,
): CommunityPost | null {
  if (
    item.itemType !==
      "artist_update" &&
    item.itemType !== "post"
  ) {
    return null;
  }

  if (item.post) {
    return item.post;
  }

  const reason =
    item.matchedFollows[0];

  if (!reason) {
    return null;
  }

  const presentation =
    subjectLookup.get(
      subjectKey(
        reason.targetType,
        reason.targetId,
      ),
    );

  const fallback =
    fallbackSubject(
      reason,
    );

  const actorType =
    presentation?.targetType ??
    reason.targetType;

  if (
    actorType !== "artist" &&
    actorType !== "person"
  ) {
    return null;
  }

  const actorId =
    presentation?.targetId ??
    reason.targetId;

  const canonicalPath =
    presentation?.canonicalPath ??
    fallback.canonicalPath;

  const slug =
    canonicalPath
      .split("/")
      .filter(Boolean)
      .pop() ||
    actorId;

  return {
    id:
      item.itemId,
    actorType,
    actorId,
    actor: {
      type:
        actorType,
      id:
        actorId,
      slug,
      name:
        presentation?.title ??
        fallback.title,
      imageUrl:
        presentation?.imageUrl ??
        fallback.imageUrl,
      canonicalPath,
      official: false, // Synthesized feed items are not verification evidence.
    },
    body:
      item.summary ||
      item.title,
    mentions:
      [],
    imageUrl:
      item.imageUrl,
    linkUrl:
      item.linkUrl,
    linkLabel:
      item.linkLabel,
    track:
      null,
    status:
      "published",
    publishedAt:
      item.publishedAt,
    withdrawnAt:
      null,
    updatedAt:
      item.publishedAt,
    quotedPostId:
      null,
    quotedPost:
      null,
    threadId:
      null,
    threadPosition:
      null,
    threadItemCount:
      null,
    canonicalPath:
      item.canonicalPath,
  };
}

function ActivityMedia({
  item,
}: {
  item: FollowingFeedItem;
}) {
  const slug =
    itemSlug(item);

  if (item.itemType === "playlist") {
    return (
      <div className="mx-auto aspect-square w-full max-w-[520px] overflow-hidden rounded-[16px] bg-[var(--wk-surface-raised)]">
        <PlaylistCoverPresentation
          src={item.imageUrl}
          altText={item.title}
          slug={slug}
          title={item.title}
          loading="lazy"
        />
      </div>
    );
  }

  if (
    (
      item.itemType === "artist_update" ||
      item.itemType === "post"
    ) &&
    !item.imageUrl
  ) {
    return null;
  }

  const shape =
    item.itemType === "release"
      ? "mx-auto aspect-square w-full max-w-[520px]"
      : "mx-auto aspect-[3/2] w-full max-w-[680px]";

  return (
    <div
      className={`${shape} overflow-hidden rounded-[16px] bg-[var(--wk-surface-raised)]`}
    >
      {item.imageUrl ? (
        <img
          src={item.imageUrl}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.015]"
        />
      ) : (
        <Ch19GradientImage
          slug={slug}
          name={item.title}
        />
      )}
    </div>
  );
}

function ActivityAction({
  label,
  active = false,
  disabled = false,
  onClick,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex min-h-10 items-center gap-2 rounded-full px-3 text-[12px] font-bold transition-colors ${
        active
          ? "bg-[var(--wk-brand-soft)] text-[var(--wk-brand)]"
          : "text-[var(--wk-text-muted)] hover:bg-[var(--wk-surface-raised)] hover:text-[var(--wk-text)]"
      } disabled:cursor-wait disabled:opacity-55`}
    >
      <WkIcon name="Bookmark" size={19} />
      <span>{label}</span>
    </button>
  );
}

function FollowingShareAction({
  item,
  subject,
}: {
  item: FollowingFeedItem;
  subject: ActivitySubject;
}) {
  const [
    popoverOpen,
    setPopoverOpen,
  ] = useState(false);

  const [
    sheetOpen,
    setSheetOpen,
  ] = useState(false);

  const triggerRef =
    useRef<HTMLButtonElement | null>(
      null,
    );

  const shareItem =
    useMemo<ShareObject>(
      () => ({
        title:
          item.title,
        subtitle:
          subject.title,
        description:
          item.summary || undefined,
        imageUrl:
          item.imageUrl,
        url:
          new URL(
            item.canonicalPath,
            PUBLIC_ORIGIN,
          ).toString(),
        type:
          item.itemType === "release"
            ? "album"
            : item.itemType === "artist_update"
              ? "artist_update"
              : item.itemType === "post"
                ? "post"
                : item.itemType,
      }),
      [
        item,
        subject.title,
      ],
    );

  const openShare = () => {
    if (
      typeof window !== "undefined" &&
      window.matchMedia(
        "(max-width: 767px)",
      ).matches
    ) {
      setPopoverOpen(false);
      setSheetOpen(true);
      return;
    }

    setSheetOpen(false);
    setPopoverOpen(true);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={openShare}
        className="inline-flex min-h-10 items-center gap-2 rounded-full px-3 text-[12px] font-bold text-[var(--wk-text-muted)] transition-colors hover:bg-[var(--wk-surface-raised)] hover:text-[var(--wk-text)]"
        aria-label={`Share ${item.title}`}
        aria-expanded={
          popoverOpen ||
          sheetOpen
        }
      >
        <WkIcon name="Share2" size={19} />
        <span>Share</span>
      </button>

      <SharePopover
        open={popoverOpen}
        onClose={() =>
          setPopoverOpen(false)
        }
        item={shareItem}
        triggerRef={triggerRef}
      />

      <ShareSheet
        open={sheetOpen}
        onClose={() =>
          setSheetOpen(false)
        }
        item={shareItem}
      />
    </>
  );
}

function FollowingReactionAction({
  state,
  reacting,
  onSelect,
}: {
  state:
    CommunityPublicReactionState | undefined;
  reacting: boolean;
  onSelect: (
    reactionType: ReactionType,
  ) => void;
}) {
  const [
    showPicker,
    setShowPicker,
  ] = useState(false);

  const triggerRef =
    useRef<HTMLButtonElement | null>(
      null,
    );

  const activeReactions =
    state?.reactions
      .filter(
        (reaction) =>
          reaction.viewerReacted,
      )
      .map(
        (reaction) =>
          reaction.reactionType,
      ) ?? [];

  const reactionCount =
    state?.reactionCount ?? 0;

  const active =
    activeReactions.length > 0;

  return (
    <div
      data-following-reaction-slot="live"
      className="relative"
    >
      <button
        ref={triggerRef}
        type="button"
        disabled={!state || reacting}
        onClick={() =>
          setShowPicker(
            (current) => !current,
          )
        }
        className={`inline-flex min-h-10 items-center gap-2 rounded-full px-3 text-[12px] font-bold transition-colors ${
          active
            ? "bg-[var(--wk-brand-soft)] text-[var(--wk-brand)]"
            : "text-[var(--wk-text-muted)] hover:bg-[var(--wk-surface-raised)] hover:text-[var(--wk-text)]"
        } disabled:cursor-wait disabled:opacity-55`}
        aria-label={
          reactionCount > 0
            ? `${reactionCount} reactions. Add or remove a reaction.`
            : "Add reaction"
        }
        aria-expanded={showPicker}
      >
        <WkIcon name="Heart" size={19} />
        <span>
          {reactionCount > 0
            ? reactionCount
            : "React"}
        </span>
      </button>

      {showPicker && state && (
        <CommunityReactionPicker
          activeReactions={activeReactions}
          anchorRef={triggerRef}
          onSelect={(reactionType) => {
            setShowPicker(false);
            onSelect(reactionType);
          }}
          onClose={() =>
            setShowPicker(false)
          }
        />
      )}
    </div>
  );
}

function FollowingActivity({
  item,
  verifiedArtists,
  subjectLookup,
  post,
  postInteraction,
  onPostWithdrawn,
  saved,
  saving,
  reactionState,
  reacting,
  onToggleSave,
  onReact,
}: {
  item: FollowingFeedItem;
  verifiedArtists: ReadonlySet<string>;
  subjectLookup: Map<string, MatureFollow>;
  post: CommunityPost | null;
  postInteraction:
    ReturnType<
      typeof usePostInteractionState
    >;
  onPostWithdrawn: (
    postId: string,
  ) => void;
  saved: boolean;
  saving: boolean;
  reactionState:
    CommunityPublicReactionState | undefined;
  reacting: boolean;
  onToggleSave: (
    item: FollowingFeedItem,
    subject: ActivitySubject,
  ) => void;
  onReact: (
    item: FollowingFeedItem,
    reactionType: ReactionType,
  ) => void;
}) {
  const subjects =
    item.matchedFollows.map(
      (reason) => {
        const presentation =
          subjectLookup.get(
            subjectKey(
              reason.targetType,
              reason.targetId,
            ),
          );

        if (!presentation) {
          return fallbackSubject(reason);
        }

        return {
          key:
            subjectKey(
              presentation.targetType,
              presentation.targetId,
            ),
          targetType:
            presentation.targetType,
          targetId: presentation.targetId,
          title:
            presentation.title,
          imageUrl:
            presentation.imageUrl,
          canonicalPath:
            presentation.canonicalPath,
        } satisfies ActivitySubject;
      },
    );

  const primarySubject =
    subjects[0] ?? {
      key: "unknown",
      targetType: "person" as const,
      title: "Someone you follow",
      imageUrl: null,
      canonicalPath: "#",
    };

  const extraSubjects =
    subjects.slice(1);

  return (
    <article
      data-following-activity
      data-following-subjects={subjects
        .map((subject) => subject.key)
        .join(" ")}
      className="scroll-mt-24 border-b border-[var(--wk-divider)] py-6 first:pt-0 md:py-7"
    >
      <div data-following-header className="px-4 md:px-0">
        <div className="flex items-center gap-3">
          {primarySubject.canonicalPath === "#" ? (
            <ActivitySubjectAvatar
              subject={primarySubject}
            />
          ) : (
            <Link
              to={primarySubject.canonicalPath}
              aria-label={primarySubject.title}
              className="shrink-0"
            >
              <ActivitySubjectAvatar
                subject={primarySubject}
              />
            </Link>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
              {primarySubject.canonicalPath === "#" ? (
                <span className="truncate text-[14px] font-black text-[var(--wk-text)] md:text-[15px]">
                  {primarySubject.title}
                </span>
              ) : (
                <Link
                  to={primarySubject.canonicalPath}
                  className="truncate text-[14px] font-black text-[var(--wk-text)] transition-colors hover:text-[var(--wk-brand)] md:text-[15px]"
                >
                  {primarySubject.title}
                </Link>
              )}

              <ArtistVerificationMark official={isVerifiedFollowingActor(item, primarySubject, verifiedArtists)} size={15} />

              {extraSubjects.length > 0 && (
                <span className="text-[11px] font-bold text-[var(--wk-text-faint)]">
                  +{extraSubjects.length} more you follow
                </span>
              )}
            </div>

            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--wk-text-muted)] md:text-[12px]">
              <span>{activityLabel(item)}</span>
              <span aria-hidden="true">·</span>
              <time dateTime={item.publishedAt}>
                {formatPublishedAt(item.publishedAt)}
              </time>
            </div>
          </div>
        </div>
      </div>

      {(item.itemType === "artist_update" || item.itemType === "post") && (post?.body || item.summary) ? (
        <div data-following-caption className="min-w-0 px-4 pt-3 md:px-0 md:pt-4">
          {item.itemType === "post" && post?.body ? (
            <PostBody
              body={post.body}
              mentions={post.mentions}
              canonicalPath={post.canonicalPath}
              openLabel={`Open Post from ${post.actor.name}`}
              className="max-w-[680px] whitespace-pre-wrap text-[16px] font-medium leading-[1.6] tracking-[-0.01em] text-[var(--wk-text)] md:text-[17px]"
            />
          ) : item.summary ? (
            <p className="max-w-[680px] whitespace-pre-wrap text-[16px] font-medium leading-[1.6] tracking-[-0.01em] text-[var(--wk-text)] md:text-[17px]">
              {item.summary}
            </p>
          ) : null}
        </div>
      ) : null}

      {(
        (
          item.itemType !== "artist_update" &&
          item.itemType !== "post"
        ) ||
        item.imageUrl
      ) && (
        <Link
          to={item.canonicalPath}
          aria-label={item.title}
          data-following-media
          className="group mt-3 block min-w-0 overflow-hidden md:mt-4"
        >
          <ActivityMedia item={item} />
        </Link>
      )}

      <div data-following-body className="min-w-0 px-4 pt-3 md:px-0 md:pt-4">
        {(
          item.itemType === "artist_update" ||
          item.itemType === "post"
        ) ? (
          <>
            {post?.track ? (
              <PostTrackAttachment
                track={post.track}
                className="mt-4 max-w-[680px]"
              />
            ) : null}

            {item.itemType === "post" && item.linkUrl ? (
              <PostLinkAttachment
                linkUrl={item.linkUrl}
                linkLabel={item.linkLabel}
                className="mt-4 block max-w-[680px]"
              />
            ) : null}


            {post?.quotedPost && (
              <QuotedPostCard
                quotedPost={post.quotedPost}
                official={isVerifiedArtistActor(post.quotedPost.actor, verifiedArtists)}
                className="mt-4 max-w-[680px]"
              />
            )}

            {post?.threadId &&
            post.threadItemCount != null &&
            post.threadItemCount > 1 ? (
              <Link
                to={post.canonicalPath}
                aria-label={`View Thread with ${post.threadItemCount} Posts`}
                className="mt-4 inline-flex items-center gap-1.5 text-[12px] font-black text-[var(--wk-brand)] transition-colors hover:text-[var(--wk-text)]"
              >
                <span>Thread</span>
                <span aria-hidden="true">·</span>
                <span>{post.threadItemCount} Posts</span>
              </Link>
            ) : null}

          </>
        ) : (
          <>
            <h2 className="text-[20px] font-bold leading-[1.24] tracking-[-0.025em] text-[var(--wk-text)] md:text-[23px]">
              <Link
                to={item.canonicalPath}
                className="transition-colors hover:text-[var(--wk-brand)]"
              >
                {item.title}
              </Link>
            </h2>

            {item.summary && (
              <p className="mt-2 line-clamp-3 max-w-[680px] text-[15px] leading-[1.55] text-[var(--wk-text-muted)] md:mt-3 md:text-[16px]">
                {item.summary}
              </p>
            )}
          </>
        )}

        {post ? (
          <PostActions
            post={post}
            saved={
              postInteraction.savedPostIds.has(
                post.id,
              )
            }
            saving={
              postInteraction.savingPostIds.has(
                post.id,
              )
            }
            reactionState={
              postInteraction.reactionStates.get(
                post.id,
              )
            }
            reacting={
              postInteraction.reactingPostIds.has(
                post.id,
              )
            }
            actionActor={
              postInteraction.viewerActor
            }
            followed={
              postInteraction.followedActorKeys.has(
                `${post.actor.type}:${post.actor.id}`,
              )
            }
            following={
              postInteraction.followingActorKeys.has(
                `${post.actor.type}:${post.actor.id}`,
              )
            }
            repostState={
              postInteraction.repostStates.get(
                post.id,
              )
            }
            reposting={
              postInteraction.repostingPostIds.has(
                post.id,
              )
            }
            blocked={
              postInteraction.blockedActorKeys.has(
                `${post.actor.type}:${post.actor.id}`,
              )
            }
            blocking={
              postInteraction.blockingActorKeys.has(
                `${post.actor.type}:${post.actor.id}`,
              )
            }
            reporting={
              postInteraction.reportingPostIds.has(
                post.id,
              )
            }
            canManage={
              postInteraction.manageableActorKeys.has(
                `${post.actor.type}:${post.actor.id}`,
              )
            }
            onToggleSave={() =>
              void postInteraction.toggleSave(
                post,
              )
            }
            onToggleFollow={() =>
              void postInteraction.toggleFollow(
                post.actor,
              )
            }
            onReact={(
              reactionType,
            ) =>
              void postInteraction.toggleReaction(
                post,
                reactionType,
              )
            }
            onToggleRepost={() =>
              void postInteraction.toggleRepost(
                post,
              )
            }
            onToggleBlock={() =>
              void postInteraction.toggleBlock(
                post.actor,
              )
            }
            onReport={(
              reason,
            ) =>
              postInteraction.submitReport(
                post,
                reason,
              )
            }
            onWithdrawn={
              onPostWithdrawn
            }
          />
        ) : (
          <div
            data-following-actions
            className="mt-4 flex items-center justify-between gap-1 border-t border-[var(--wk-divider)] pt-2 md:mt-5"
          >
            <ActivityAction
              label={
                saved
                  ? "Saved"
                  : "Save"
              }
              active={saved}
              disabled={saving}
              onClick={() =>
                onToggleSave(
                  item,
                  primarySubject,
                )
              }
            />

            <FollowingShareAction
              item={item}
              subject={primarySubject}
            />

            <FollowingReactionAction
              state={
                reactionState
              }
              reacting={
                reacting
              }
              onSelect={(
                reactionType,
              ) =>
                onReact(
                  item,
                  reactionType,
                )
              }
            />
          </div>
        )}
      </div>
    </article>
  );
}

function FeedSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[760px]">
      {Array.from({ length: 3 }).map(
        (_, index) => (
          <div
            key={index}
            className="border-b border-[var(--wk-divider)] py-8 first:pt-0 md:py-11"
          >
            <div className="flex items-center gap-3 px-4 md:px-0">
              <div className="h-11 w-11 animate-pulse rounded-full bg-[var(--wk-surface-raised)]" />
              <div className="space-y-2">
                <div className="h-3 w-32 animate-pulse rounded bg-[var(--wk-surface-raised)]" />
                <div className="h-2.5 w-44 animate-pulse rounded bg-[var(--wk-surface-raised)]" />
              </div>
            </div>
            <div className="mt-4 aspect-[4/3] animate-pulse bg-[var(--wk-surface-raised)] md:mt-5 md:aspect-[16/10] md:rounded-[28px]" />
            <div className="space-y-3 px-4 pt-4 md:px-0">
              <div className="h-6 w-4/5 animate-pulse rounded bg-[var(--wk-surface-raised)]" />
              <div className="h-3 w-full animate-pulse rounded bg-[var(--wk-surface-raised)]" />
            </div>
          </div>
        ),
      )}
    </div>
  );
}

export default function FollowingPage() {
  const authUser =
    useAuthUser();

  const [
    viewerActor,
    setViewerActor,
  ] = useState<PostActor | null>(
    null,
  );

  const [items, setItems] =
    useState<FollowingFeedItem[]>([]);
  const [feedFilter, setFeedFilter] = useState<"all" | "artists">("all");

  const [follows, setFollows] =
    useState<FollowingPresentationItem[]>([]);

  const [savedKeys, setSavedKeys] =
    useState<Set<string>>(
      () => new Set(),
    );

  const [savingKeys, setSavingKeys] =
    useState<Set<string>>(
      () => new Set(),
    );

  const [
    reactionStates,
    setReactionStates,
  ] = useState<
    Map<string, CommunityPublicReactionState>
  >(
    () => new Map(),
  );

  const [
    reactingKeys,
    setReactingKeys,
  ] = useState<Set<string>>(
    () => new Set(),
  );

  const [loading, setLoading] =
    useState(true);

  const [loadingMore, setLoadingMore] =
    useState(false);

  const [hasMore, setHasMore] =
    useState(false);

  const [error, setError] =
    useState<string | null>(null);

  const [actionError, setActionError] =
    useState<string | null>(null);

  const [reloadKey, setReloadKey] =
    useState(0);

  const [guestIntentToken, setGuestIntentToken] =
    useState<string | null>(() => {
      if (typeof window === "undefined") {
        return null;
      }

      return new URLSearchParams(
        window.location.search,
      ).get("followIntent");
    });

  const [guestIntentError, setGuestIntentError] =
    useState<string | null>(null);

  const [guestClaimRetryKey, setGuestClaimRetryKey] =
    useState(0);

  const [activeAnchorKey, setActiveAnchorKey] =
    useState<string | null>(null);

  const isSignedIn =
    !authUser.loading &&
    Boolean(authUser.id);

  useEffect(() => {
    let cancelled = false;

    if (authUser.loading) {
      return () => {
        cancelled = true;
      };
    }

    if (!authUser.id) {
      setItems([]);
      setFollows([]);
      setViewerActor(null);
      setSavedKeys(new Set());
      setReactionStates(new Map());
      setReactingKeys(new Set());
      setError(null);
      setActionError(null);
      setHasMore(false);
      setLoading(false);

      return () => {
        cancelled = true;
      };
    }

    if (guestIntentToken) {
      setLoading(false);
      return () => {
        cancelled = true;
      };
    }

    setLoading(true);
    setError(null);
    setActionError(null);

    Promise.all([
      getFollowingFeed({
        limit: PAGE_SIZE,
      }),
      getUserFollowing(
        authUser.id,
      ),
      getUserSaves(
        authUser.id,
      ),
    ])
      .then(([
        feed,
        nextFollows,
        nextSaves,
      ]) => {
        if (cancelled) {
          return;
        }

        setItems(feed.items);
        setFollows(nextFollows);
        setViewerActor(feed.viewerActor);
        setSavedKeys(
          readSavedKeys(
            nextSaves,
          ),
        );
        setHasMore(
          feed.items.length === PAGE_SIZE,
        );
      })
      .catch((nextError) => {
        if (cancelled) {
          return;
        }

        setError(
          nextError instanceof Error
            ? nextError.message
            : "Could not load Following.",
        );
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    authUser.loading,
    authUser.id,
    reloadKey,
    guestIntentToken,
  ]);

  useEffect(() => {
    let cancelled = false;

    if (
      authUser.loading
      || !authUser.id
      || !guestIntentToken
    ) {
      return () => {
        cancelled = true;
      };
    }

    setGuestIntentError(null);

    claimGuestFollowIntent(
      guestIntentToken,
    )
      .then(() => {
        if (cancelled) {
          return;
        }

        clearGuestFollowingDraft();
        setGuestIntentToken(null);

        if (typeof window !== "undefined") {
          window.history.replaceState(
            {},
            document.title,
            "/following",
          );
        }

        setReloadKey(
          (value) => value + 1,
        );
      })
      .catch((nextError) => {
        if (cancelled) {
          return;
        }

        console.error(
          "Could not claim guest Following choices:",
          nextError,
        );
        setGuestIntentError(
          "We could not keep your Artists yet. Try once more.",
        );
      });

    return () => {
      cancelled = true;
    };
  }, [
    authUser.id,
    authUser.loading,
    guestIntentToken,
    guestClaimRetryKey,
  ]);

  useEffect(() => {
    let cancelled = false;

    if (
      !authUser.id
      || items.length === 0
    ) {
      setReactionStates(
        new Map(),
      );

      return () => {
        cancelled = true;
      };
    }

    getReactionStateForPublicTargets(
      items.map(
        (item) => ({
          targetType:
            item.itemType,
          targetId:
            item.itemId,
        }),
      ),
    )
      .then((states) => {
        if (cancelled) {
          return;
        }

        setReactionStates(
          new Map(
            states.map(
              (state) => [
                `${state.targetType}:${state.targetId}`,
                state,
              ],
            ),
          ),
        );
      })
      .catch((nextError) => {
        if (cancelled) {
          return;
        }

        setActionError(
          nextError instanceof Error
            ? nextError.message
            : "Reactions are unavailable right now.",
        );
      });

    return () => {
      cancelled = true;
    };
  }, [
    authUser.id,
    items,
  ]);

  const matureFollows =
    useMemo(
      () =>
        follows.filter(
          (
            follow,
          ): follow is MatureFollow =>
            follow.targetType === "person" ||
            follow.targetType === "artist",
        ),
      [follows],
    );

  const subjectLookup =
    useMemo(
      () => {
        const lookup =
          new Map(
            matureFollows.map(
              (follow) => [
                subjectKey(
                  follow.targetType,
                  follow.targetId,
                ),
                follow,
              ],
            ),
          );

        if (viewerActor?.type === "person") {
          lookup.set(
            subjectKey(
              "person",
              viewerActor.id,
            ),
            {
              followId: "self",
              targetType: "person",
              targetId: viewerActor.id,
              targetSlug: viewerActor.slug,
              createdAt: "",
              title: viewerActor.name,
              imageUrl: viewerActor.imageUrl,
              canonicalPath: viewerActor.canonicalPath,
            },
          );
        }

        return lookup;
      },
      [
        matureFollows,
        viewerActor,
      ],
    );

  const postEntities =
    useMemo(
      () =>
        items.flatMap(
          (item) => {
            const post =
              followingPostFromItem(
                item,
                subjectLookup,
              );

            return post
              ? [post]
              : [];
          },
        ),
      [
        items,
        subjectLookup,
      ],
    );

  const postInteraction =
    usePostInteractionState(
      postEntities,
    );

  const postLookup =
    useMemo(
      () =>
        new Map(
          postEntities.map(
            (post) => [
              post.id,
              post,
            ],
          ),
        ),
      [postEntities],
    );

  const handlePostWithdrawn =
    useCallback(
      (
        postId: string,
      ) => {
        setItems(
          (current) =>
            current.filter(
              (item) =>
                !(
                  (
                    item.itemType ===
                      "post" ||
                    item.itemType ===
                      "artist_update"
                  ) &&
                  item.itemId ===
                    postId
                ),
            ),
        );
      },
      [],
    );


  const activityAnchors =
    useMemo(
      () => {
        const anchors =
          new Map<string, ActivityAnchor>();

        items.forEach((item) => {
          item.matchedFollows.forEach(
            (reason) => {
              const key =
                subjectKey(
                  reason.targetType,
                  reason.targetId,
                );

              const existing =
                anchors.get(key);

              if (existing) {
                existing.count += 1;
                return;
              }

              const presentation =
                subjectLookup.get(key);

              const subject =
                presentation
                  ? {
                      key,
                      targetType:
                        presentation.targetType,
                      targetId: presentation.targetId,
                      title:
                        presentation.title,
                      imageUrl:
                        presentation.imageUrl,
                      canonicalPath:
                        presentation.canonicalPath,
                    } satisfies ActivitySubject
                  : fallbackSubject(reason);

              anchors.set(
                key,
                {
                  ...subject,
                  count: 1,
                },
              );
            },
          );
        });

        return Array.from(
          anchors.values(),
        );
      },
      [
        items,
        subjectLookup,
      ],
    );

  useEffect(() => {
    if (activityAnchors.length === 0) {
      setActiveAnchorKey(null);
      return;
    }

    setActiveAnchorKey((current) =>
      current &&
      activityAnchors.some(
        (anchorItem) =>
          anchorItem.key === current,
      )
        ? current
        : activityAnchors[0].key,
    );
  }, [activityAnchors]);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof IntersectionObserver === "undefined" ||
      items.length === 0
    ) {
      return;
    }

    const nodes =
      Array.from(
        document.querySelectorAll<HTMLElement>(
          "[data-following-activity]",
        ),
      );

    if (nodes.length === 0) {
      return;
    }

    const observer =
      new IntersectionObserver(
        (entries) => {
          const visible =
            entries
              .filter(
                (entry) =>
                  entry.isIntersecting,
              )
              .sort(
                (left, right) =>
                  left.boundingClientRect.top -
                  right.boundingClientRect.top,
              );

          const nearest =
            visible[0]?.target as
              | HTMLElement
              | undefined;

          const key =
            nearest?.dataset
              .followingSubjects
              ?.split(" ")
              .filter(Boolean)[0];

          if (key) {
            setActiveAnchorKey(key);
          }
        },
        {
          rootMargin:
            "-18% 0px -68% 0px",
          threshold: [
            0,
            0.15,
            0.5,
          ],
        },
      );

    nodes.forEach((node) =>
      observer.observe(node),
    );

    return () => {
      observer.disconnect();
    };
  }, [items]);

  const scrollToAnchor =
    useCallback(
      (key: string) => {
        if (typeof document === "undefined") {
          return;
        }

        const nodes =
          Array.from(
            document.querySelectorAll<HTMLElement>(
              "[data-following-activity]",
            ),
          );

        const target =
          nodes.find(
            (node) =>
              node.dataset
                .followingSubjects
                ?.split(" ")
                .includes(key),
          );

        if (!target) {
          return;
        }

        setActiveAnchorKey(key);

        target.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      },
      [],
    );

  const toggleSave =
    useCallback(
      async (
        item: FollowingFeedItem,
        subject: ActivitySubject,
      ) => {
        const key =
          itemKey(item);

        if (savingKeys.has(key)) {
          return;
        }

        const nextSaved =
          !savedKeys.has(key);

        setActionError(null);
        setSavingKeys(
          (current) => {
            const next =
              new Set(current);
            next.add(key);
            return next;
          },
        );

        setSavedKeys(
          (current) => {
            const next =
              new Set(current);

            if (nextSaved) {
              next.add(key);
            } else {
              next.delete(key);
            }

            return next;
          },
        );

        try {
          await setSavedState({
            entityType:
              item.itemType,
            entityId:
              item.itemId,
            entitySlug:
              itemSlug(item),
            entityUrl:
              item.canonicalPath,
            title:
              item.title,
            subtitle:
              subject.title,
            imageUrl:
              item.imageUrl || undefined,
            saved:
              nextSaved,
          });
        } catch (nextError) {
          setSavedKeys(
            (current) => {
              const next =
                new Set(current);

              if (nextSaved) {
                next.delete(key);
              } else {
                next.add(key);
              }

              return next;
            },
          );

          setActionError(
            nextError instanceof Error
              ? nextError.message
              : "Could not update this save.",
          );
        } finally {
          setSavingKeys(
            (current) => {
              const next =
                new Set(current);
              next.delete(key);
              return next;
            },
          );
        }
      },
      [
        savedKeys,
        savingKeys,
      ],
    );

  const toggleReaction =
    useCallback(
      async (
        item: FollowingFeedItem,
        reactionType: ReactionType,
      ) => {
        const key =
          itemKey(item);

        if (
          reactingKeys.has(key)
        ) {
          return;
        }

        const currentState =
          reactionStates.get(key);

        if (!currentState) {
          return;
        }

        setActionError(null);

        setReactingKeys(
          (current) => {
            const next =
              new Set(current);
            next.add(key);
            return next;
          },
        );

        setReactionStates(
          (current) => {
            const next =
              new Map(current);

            next.set(
              key,
              toggleReactionState(
                currentState,
                reactionType,
              ),
            );

            return next;
          },
        );

        try {
          await reactToTarget({
            targetType:
              item.itemType,
            targetId:
              item.itemId,
            reactionType,
          });

          const [freshState] =
            await getReactionStateForPublicTargets([
              {
                targetType:
                  item.itemType,
                targetId:
                  item.itemId,
              },
            ]);

          if (freshState) {
            setReactionStates(
              (current) => {
                const next =
                  new Map(current);
                next.set(
                  key,
                  freshState,
                );
                return next;
              },
            );
          }
        } catch (nextError) {
          setReactionStates(
            (current) => {
              const next =
                new Map(current);
              next.set(
                key,
                currentState,
              );
              return next;
            },
          );

          setActionError(
            nextError instanceof Error
              ? nextError.message
              : "Could not update this reaction.",
          );
        } finally {
          setReactingKeys(
            (current) => {
              const next =
                new Set(current);
              next.delete(key);
              return next;
            },
          );
        }
      },
      [
        reactingKeys,
        reactionStates,
      ],
    );

  const loadMore = async () => {
    if (
      loadingMore ||
      !hasMore
    ) {
      return;
    }

    const cursor =
      followingFeedCursorFrom(items);

    if (!cursor) {
      setHasMore(false);
      return;
    }

    setLoadingMore(true);
    setError(null);

    try {
      const nextPage =
        await getFollowingFeed({
          limit: PAGE_SIZE,
          cursor,
        });

      setItems((current) => {
        const byKey =
          new Map(
            current.map(
              (item) => [
                item.itemKey,
                item,
              ],
            ),
          );

        nextPage.items.forEach(
          (item) => {
            byKey.set(
              item.itemKey,
              item,
            );
          },
        );

        return Array.from(
          byKey.values(),
        );
      });

      setHasMore(
        nextPage.items.length === PAGE_SIZE,
      );
    } catch (nextError) {
      setError(
        nextError instanceof Error
          ? nextError.message
          : "Could not load more Following items.",
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const visibleItems = feedFilter === "artists"
    ? items.filter((item) => item.matchedFollows.some((reason) => reason.targetType === "artist"))
    : items;

  const verifiedArtists = useArtistVerification(isSignedIn && !loading && !authUser.loading && !guestIntentToken ? [
    ...followingArtistActorIds(visibleItems),
    ...activityAnchors.slice(0, 6).flatMap(subject => subject.targetType === "artist" && subject.targetId ? [subject.targetId] : []),
  ] : []);

  return (
    <main data-wk-workbook-screen="following" className="min-h-screen bg-[var(--wk-bg)] text-[var(--wk-text)]">
      <MetaTags
        title="Following"
        description="What’s moving through your circle on WAKILISHA."
        robots="noindex,nofollow"
      />

      <div data-wk-following-layout className={isSignedIn ? "grid w-full grid-cols-1 lg:grid-cols-[minmax(0,600px)_minmax(0,1fr)]" : "w-full"}>
        <div data-wk-following-timeline className="min-w-0 border-r-0 border-[var(--wk-divider)] lg:border-r">
        <header data-following-masthead className="sticky top-0 z-20 border-b border-[var(--wk-divider)] bg-[var(--wk-surface)] backdrop-blur-xl">
          {isSignedIn ? (
            <nav aria-label="Following feed filters" className="grid h-14 grid-cols-2">
              {([
                ["all", "Following"],
                ["artists", "Artists only"],
              ] as const).map(([value, label]) => (
                <button key={value} type="button" onClick={() => setFeedFilter(value)}
                  aria-pressed={feedFilter === value}
                  className={`relative flex items-center justify-center px-3 text-[14px] transition-colors ${feedFilter === value ? "font-bold text-[var(--wk-text)]" : "font-medium text-[var(--wk-text-muted)] hover:bg-[var(--wk-surface-raised)]"}`}>
                  {label}
                  {feedFilter === value ? <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px] bg-[var(--wk-brand)]" /> : null}
                </button>
              ))}
            </nav>
          ) : (
            <div className="flex h-14 items-center px-5 text-[18px] font-bold">Following</div>
          )}
        </header>

        {isSignedIn && viewerActor?.type === "person" && (
          <section data-wk-following-composer className="border-b border-[var(--wk-divider)]">
            <PostComposer
              compactFollowing
              actor={viewerActor}
              onSaved={() => {
                setActionError(null);
                setReloadKey(
                  (value) => value + 1,
                );
              }}
              onError={setActionError}
            />
          </section>
        )}

        {authUser.loading || loading ? (
          <FeedSkeleton />
        ) : !isSignedIn ? (
          <GuestFollowingPicker />
        ) : guestIntentToken ? (
          <section className="mx-4 rounded-3xl border border-[var(--wk-border)] bg-[var(--wk-surface)] px-6 py-14 text-center md:mx-0">
            {guestIntentError ? (
              <>
                <WkIcon name="TriangleAlert" size={24} className="text-[var(--wk-text-faint)]" aria-hidden="true" />
                <h2 className="mt-4 text-[20px] font-black tracking-[-0.03em]">
                  We couldn’t finish following
                </h2>
                <p className="mx-auto mt-2 max-w-md text-[13px] leading-relaxed text-[var(--wk-text-muted)]">
                  {guestIntentError}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setGuestClaimRetryKey(
                      (value) => value + 1,
                    )
                  }
                  className="mt-5 rounded-full bg-[var(--wk-brand)] px-5 py-3 text-[12px] font-black text-[var(--wk-brand-on)]"
                >
                  Try Again
                </button>
              </>
            ) : (
              <>
                <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-[var(--wk-border)] border-t-[var(--wk-brand)]" />
                <h2 className="mt-5 text-[20px] font-black tracking-[-0.03em]">
                  Saving your follows
                </h2>
                <p className="mx-auto mt-2 max-w-md text-[13px] leading-relaxed text-[var(--wk-text-muted)]">
                  Saving the artists you chose.
                </p>
              </>
            )}
          </section>
        ) : error && items.length === 0 ? (
          <section className="mx-4 rounded-2xl border border-[var(--wk-border)] bg-[var(--wk-surface)] px-6 py-14 text-center md:mx-0">
            <WkIcon name="TriangleAlert" size={24} className="text-[var(--wk-text-faint)]" aria-hidden="true" />
            <p className="mt-3 text-[13px] font-bold text-[var(--wk-text-muted)]">
              {error}
            </p>
            <button
              type="button"
              onClick={() =>
                setReloadKey(
                  (value) => value + 1,
                )
              }
              className="mt-4 cursor-pointer text-[12px] font-black text-[var(--wk-brand)] hover:underline"
            >
              Try Again
            </button>
          </section>
        ) : visibleItems.length === 0 ? (
          <section className="mx-4 rounded-3xl border border-dashed border-[var(--wk-border)] bg-[var(--wk-surface)] px-6 py-14 text-center md:mx-0">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--wk-surface-raised)] text-[var(--wk-text-muted)]">
              <WkIcon name="Radar" size={24} aria-hidden="true" />
            </div>
            <h2 className="mt-5 text-[20px] font-black tracking-[-0.03em]">
              {matureFollows.length === 0
                ? "Find your people"
                : feedFilter === "artists" ? "No artist updates yet" : "Nothing new yet"}
            </h2>
            <p className="mx-auto mt-2 max-w-md text-[13px] leading-relaxed text-[var(--wk-text-muted)]">
              {matureFollows.length === 0
                ? "Follow people whose work you value and artists you want to keep up with."
                : "The people and artists you follow do not have public work to show here yet."}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <Link
                to="/artists"
                className="rounded-full bg-[var(--wk-brand)] px-4 py-2.5 text-[12px] font-black text-[var(--wk-brand-on)]"
              >
                Find Artists
              </Link>
              <Link
                to="/"
                className="rounded-full border border-[var(--wk-border)] bg-[var(--wk-bg)] px-4 py-2.5 text-[12px] font-black text-[var(--wk-text)]"
              >
                Read Stories
              </Link>
            </div>
          </section>
        ) : (
          <>
            <section
              aria-label="Following activity"
              className="w-full"
            >
              {visibleItems.map((item) => {
                const key =
                  itemKey(item);

                return (
                  <FollowingActivity
                    key={item.itemKey}
                    item={item}
                    subjectLookup={subjectLookup}
                    verifiedArtists={verifiedArtists}
                    post={
                      postLookup.get(
                        item.itemId,
                      ) ?? null
                    }
                    postInteraction={
                      postInteraction
                    }
                    onPostWithdrawn={
                      handlePostWithdrawn
                    }
                    saved={
                      savedKeys.has(key)
                    }
                    saving={
                      savingKeys.has(key)
                    }
                    reactionState={
                      reactionStates.get(key)
                    }
                    reacting={
                      reactingKeys.has(key)
                    }
                    onToggleSave={toggleSave}
                    onReact={toggleReaction}
                  />
                );
              })}
            </section>

            {actionError && (
              <div className="mx-4 mt-4 rounded-xl border border-[var(--wk-border)] bg-[var(--wk-surface)] px-4 py-3 text-[12px] text-[var(--wk-text-muted)] md:mx-0">
                {actionError}
              </div>
            )}

            {error && (
              <div className="mx-4 mt-4 rounded-xl border border-[var(--wk-border)] bg-[var(--wk-surface)] px-4 py-3 text-[12px] text-[var(--wk-text-muted)] md:mx-0">
                {error}
              </div>
            )}

            {hasMore && (
              <div className="mt-7 flex justify-center px-4 md:px-0">
                <button
                  type="button"
                  onClick={loadMore}
                  disabled={loadingMore}
                  className="cursor-pointer rounded-full border border-[var(--wk-border)] bg-[var(--wk-surface)] px-5 py-3 text-[12px] font-black text-[var(--wk-text)] transition-colors hover:border-[var(--wk-border-2)] disabled:cursor-wait disabled:opacity-60"
                >
                  {loadingMore
                    ? "Loading..."
                    : "Show More"}
                </button>
              </div>
            )}
          </>
        )}
        </div>
        {isSignedIn ? (
          <aside data-wk-following-discovery className="hidden min-w-0 px-5 py-5 lg:block" aria-label="Your Following circle">
            <Link to="/search" className="flex min-h-11 items-center gap-3 rounded-full bg-[var(--wk-surface-raised)] px-4 text-[13px] text-[var(--wk-text-muted)] hover:text-[var(--wk-text)]">
              <WkIcon name="Search" size={16} aria-hidden="true" /> Search WAKILISHA
            </Link>
            <section className="mt-4 rounded-[18px] border border-[var(--wk-border)] px-4 py-4" aria-label="New releases from your circle">
              <h2 className="text-[19px] font-bold tracking-[-0.02em] text-[var(--wk-text)]">Out this week</h2>
              {items.filter((item) => item.itemType === "release" && Date.now() - new Date(item.publishedAt).getTime() < 7 * 24 * 60 * 60 * 1000).slice(0, 3).length ? (
                <div className="mt-3 grid gap-1">
                  {items.filter((item) => item.itemType === "release" && Date.now() - new Date(item.publishedAt).getTime() < 7 * 24 * 60 * 60 * 1000).slice(0, 3).map((release) => (
                    <Link key={release.itemKey} to={release.canonicalPath} className="flex min-h-14 items-center gap-3 rounded-xl px-1 py-1.5 hover:bg-[var(--wk-surface-raised)]">
                      {release.imageUrl ? (
                        <img src={release.imageUrl} alt="" loading="lazy" className="h-11 w-11 shrink-0 rounded-md object-contain" />
                      ) : (
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-[var(--wk-surface-raised)] text-[var(--wk-text-muted)]">
                          <WkIcon name="Album" size={18} aria-hidden="true" />
                        </span>
                      )}
                      <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[var(--wk-text)]">{release.title}</span>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="mt-3 text-[12px] leading-relaxed text-[var(--wk-text-muted)]">No new releases from your circle this week.</p>
              )}
            </section>
            <section className="mt-3 rounded-[18px] border border-[var(--wk-border)] px-4 py-4" aria-label="People in your feed">
              <h2 className="text-[19px] font-bold tracking-[-0.02em] text-[var(--wk-text)]">Your circle</h2>
              {activityAnchors.length > 0 ? (
                <div className="mt-3 grid gap-1">
                  {activityAnchors.slice(0, 6).map((person) => (
                    <button key={person.key} type="button" onClick={() => scrollToAnchor(person.key)} aria-current={person.key === activeAnchorKey ? "true" : undefined} className="flex min-h-[58px] w-full items-center gap-3 rounded-xl px-1 text-left transition-colors hover:bg-[var(--wk-surface-raised)]">
                      <ActivityAnchorAvatar subject={person} active={person.key === activeAnchorKey} />
                      <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[var(--wk-text)]">{person.title}<ArtistVerificationMark official={person.targetType === "artist" && verifiedArtists.has(person.targetId?.toLowerCase() ?? "")} size={14} className="ml-1.5" /></span>
                      <WkIcon name="ArrowUpRight" size={15} className="text-[var(--wk-text-faint)]" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              ) : (
                <p className="mt-3 text-[13px] leading-relaxed text-[var(--wk-text-muted)]">New work from people you follow will appear here.</p>
              )}
              <Link to="/artists" className="mt-4 inline-flex min-h-11 items-center text-[13px] font-semibold text-[var(--wk-brand)] hover:underline">Discover artists</Link>
            </section>
            <Link to="/profile" className="mt-4 inline-flex min-h-11 items-center gap-2 text-[12px] font-semibold text-[var(--wk-text-muted)] hover:text-[var(--wk-text)]">
              <WkIcon name="Settings2" size={16} aria-hidden="true" /> Manage Following
            </Link>
          </aside>
        ) : null}
      </div>
    </main>
  );
}
