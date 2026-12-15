// Artist-authored identity only; never use a music attachment or Person ID.
import type { CommunityPost } from "@/services/community/posts";
import type { FollowingFeedItem } from "@/services/community/followingFeed";

type IdentityActor = { type: string; id: string };

export function postVerificationArtistIds(posts: readonly CommunityPost[]): string[] {
  return posts.flatMap(post => {
    const ids: string[] = [];
    if (post.actor.type === "artist") ids.push(post.actor.id);
    const quote = post.quotedPost;
    if (quote?.available && quote.actor?.type === "artist") ids.push(quote.actor.id);
    return ids;
  });
}

export function isVerifiedArtistActor(actor: IdentityActor | null | undefined, verified: ReadonlySet<string>): boolean {
  return actor?.type === "artist" && verified.has(actor.id.toLowerCase());
}

export function followingArtistActorIds(items: readonly FollowingFeedItem[]): string[] {
  return items.flatMap(item => {
    if ((item.itemType !== "post" && item.itemType !== "artist_update") || !item.post) return [];
    const ids = postVerificationArtistIds([item.post]);
    if (item.repostActor?.type === "artist") ids.push(item.repostActor.id);
    return ids;
  });
}

export function isVerifiedFollowingActor(
  item: FollowingFeedItem,
  subject: { targetType: string; targetId?: string },
  verified: ReadonlySet<string>,
): boolean {
  if ((item.itemType !== "post" && item.itemType !== "artist_update") || !item.post) return false;
  const actor = item.repostActor ?? item.post.actor;
  return subject.targetType === "artist" && subject.targetId === actor.id && isVerifiedArtistActor(actor, verified);
}
