// The v-invite mark as the tab icon. index.html is shared with v-menu, so its
// icons are v-menu's until something replaces them. Its own module so the
// published invitation's small root (PublishedInviteRoot) can brand the tab
// without importing the app shell.
//
// Served from public/ rather than imported, so the sandboxed template iframe can
// load the same file by absolute URL (see RichRenderer's __ORIGIN__). The mark
// is drawn at 34px and as the tab icon; the 256px original behind it (60 kB,
// still used inside the invitations) was being downloaded for both.
export const VI_MARK = '/v-invite-mark-96.png';

export function brandInviteTab(): void {
  document.title = 'v-invite.uz';
  document.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"]').forEach((l) => l.remove());
  for (const rel of ['icon', 'shortcut icon', 'apple-touch-icon']) {
    const link = document.createElement('link');
    link.rel = rel;
    link.href = VI_MARK;
    document.head.appendChild(link);
  }
}
