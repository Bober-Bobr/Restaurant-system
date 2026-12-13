import type { InvitationGalleryItem } from './invitation.service';

export function normalizeGalleryItems(
  items: Array<string | InvitationGalleryItem> | null | undefined
): InvitationGalleryItem[] {
  return (items ?? []).map((it) =>
    typeof it === 'string' ? { photoUrl: it, videoUrl: null } : { photoUrl: it.photoUrl, videoUrl: it.videoUrl ?? null }
  );
}
