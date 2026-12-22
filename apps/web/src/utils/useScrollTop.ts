import { useLayoutEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

/**
 * A new page opens at its top.
 *
 * The router swaps the page and leaves the window where it was, so pressing
 * "View summary" at the foot of a long menu opened the Summary at ITS foot.
 * Before the paint, so the wrong place is never seen, and `instant` because
 * index.css makes scrolling smooth, which would run the page past the guest.
 * The browser's own Back keeps the place it remembers.
 */
export function useScrollTop() {
  const { pathname } = useLocation();
  const how = useNavigationType();
  useLayoutEffect(() => {
    if (how !== 'POP') window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [pathname, how]);
}
