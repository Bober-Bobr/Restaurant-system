import { PublicPlaquePage } from './PublicPlaquePage';
import { publishedPage } from '../utils/published';

// ── v-connect.uz/<slug>, as a root of its own ───────────────────────────────
// The page behind an NFC tag used to arrive inside the v-menu app — every admin
// page, the whole three-language dictionary, ~200 kB gzipped of script that a
// phone had to download AND parse before drawing a plaque. main.tsx now picks
// this root when index.html has recognised a plaque, and index.html preloads
// exactly its files (vite.config.ts, preloadRoot), so it costs no extra trip.
export default function PlaqueRoot() {
  const page = publishedPage();
  return <PublicPlaquePage slug={page?.slug ?? ''} />;
}
