import { lchToHex } from './color';
import type { anchorsOf } from './recolor';

// ── Openings ─────────────────────────────────────────────────────────────────
// What a guest sees first, in place of the template's own: an envelope, a pair
// of curtains, doors, a sealed sheet, or only the names on a plain ground. All
// five are drawn in the look's colours with nothing to download.
//
// The runtime builds the pieces and takes the tap; how they look and how they
// part is here. `.is-open` is the only state there is.

type Anchors = ReturnType<typeof anchorsOf>;

/**
 * The ground laid over the page from its very first paint.
 *
 * The opening is built by a script at the foot of the page, and without this a
 * guest would see the invitation for a moment before it is covered up. It takes
 * ITSELF away after a few seconds whatever happens: a script that failed must
 * cost the guest an envelope, never the invitation.
 */
export const coverCss = (a: Anchors, kind: string): string =>
  `html:not(.va-ready)::before{content:"";position:fixed;inset:0;z-index:2147480000;background:${groundOf(a, kind)};animation:vaCoverAway .5s 5s forwards}`
  + '@keyframes vaCoverAway{to{opacity:0;visibility:hidden}}';

// With no opening at all the cover is only there while the template's own is
// being passed, so it is the colour of the page that follows.
const onPaper = (kind: string) => kind === 'envelope' || kind === 'seal' || kind === 'none';
const groundOf = (a: Anchors, kind: string): string =>
  (onPaper(kind) && !a.night ? lchToHex({ ...a.paper, l: a.paper.l - 0.03 }) : lchToHex(a.deep));

export function openingCss(a: Anchors, kind: string): string {
  const light = lchToHex({ l: 0.96, c: Math.min(a.paper.c, 0.02), h: a.paper.h });
  const deep = lchToHex(a.deep);
  const fold = lchToHex({ ...a.deep, l: a.deep.l - 0.07 });
  const lit = lchToHex({ ...a.deep, l: a.deep.l + 0.06 });
  const metal = lchToHex({ ...a.accent, l: Math.max(0.68, Math.min(a.accent.l, 0.8)) });
  const ink = onPaper(kind) && !a.night ? lchToHex({ ...a.ink, l: Math.min(a.ink.l, 0.32) }) : light;
  const ease = 'cubic-bezier(.7,0,.2,1)';
  const base = `#__vaOpen{position:fixed;inset:0;z-index:2147480001;overflow:hidden;cursor:pointer;display:grid;place-items:center;outline:none;-webkit-tap-highlight-color:transparent;font-family:var(--lk-body);color:${ink}}`
    + '#__vaOpen *{box-sizing:border-box}#__vaOpen i{font-style:normal;display:block}'
    + '#__vaOpen .c{position:relative;z-index:5;display:grid;justify-items:center;gap:18px;padding:24px;max-width:88vw;text-align:center;transition:opacity .5s ease}'
    + '#__vaOpen b{font-family:var(--lk-display);font-weight:400;font-size:min(10.5vw,58px);line-height:1.15;white-space:pre-line;text-wrap:balance}'
    + '#__vaOpen u{text-decoration:none;font-size:13px;letter-spacing:.2em;text-transform:uppercase;opacity:.8;animation:vaHint 2.4s ease-in-out infinite}'
    + '@keyframes vaHint{50%{opacity:.35}}'
    + '#__vaOpen:focus-visible .c{outline:2px solid currentColor;outline-offset:6px}'
    + '#__vaOpen.is-open .c{opacity:0}'
    + '@media(prefers-reduced-motion:reduce){#__vaOpen u{animation:none}}';
  const halves = (extra: string) => `#__vaOpen .l,#__vaOpen .r{position:absolute;top:0;bottom:0;width:50.2%;${extra}}#__vaOpen .l{left:0}#__vaOpen .r{right:0}`;
  switch (kind) {
    case 'curtain': return base
      + halves(`background:repeating-linear-gradient(90deg,${fold} 0,${deep} 14px,${lit} 26px,${deep} 38px,${fold} 52px);transition:transform 1.9s ${ease};box-shadow:0 0 40px rgba(0,0,0,.5)`)
      + `#__vaOpen .l{border-right:3px solid ${metal};transform-origin:0 50%}#__vaOpen .r{border-left:3px solid ${metal};transform-origin:100% 50%}`
      + '#__vaOpen .c::before{content:"";position:absolute;inset:-16% -22%;z-index:-1;background:radial-gradient(closest-side,rgba(0,0,0,.42),transparent)}'
      + '#__vaOpen.is-open .l{transform:translateX(-101%) scaleX(.6)}#__vaOpen.is-open .r{transform:translateX(101%) scaleX(.6)}';
    case 'doors': return base
      + '#__vaOpen{perspective:1500px}'
      + halves(`background:linear-gradient(90deg,${fold},${deep} 18%,${lit} 50%,${deep} 82%,${fold});transition:transform 1.9s ${ease},opacity .5s ease 1.4s`)
      + `#__vaOpen .l::before,#__vaOpen .r::before{content:"";position:absolute;inset:4vh 11% 52vh;border:1px solid ${metal};outline:1px solid ${metal};outline-offset:-9px;box-shadow:inset 0 0 30px rgba(0,0,0,.35)}`
      + `#__vaOpen .l::after,#__vaOpen .r::after{content:"";position:absolute;inset:52vh 11% 4vh;border:1px solid ${metal};outline:1px solid ${metal};outline-offset:-9px;box-shadow:inset 0 0 30px rgba(0,0,0,.35)}`
      + '#__vaOpen .l{transform-origin:0 50%;box-shadow:inset -1px 0 0 rgba(0,0,0,.5)}#__vaOpen .r{transform-origin:100% 50%}'
      + `#__vaOpen .c{padding:22px 34px;background:${deep};border:1px solid ${metal};outline:1px solid ${metal};outline-offset:5px}`
      + '#__vaOpen.is-open .l{transform:rotateY(-102deg);opacity:0}#__vaOpen.is-open .r{transform:rotateY(102deg);opacity:0}';
    case 'seal': return base
      + halves(`background:${groundOf(a, kind)};transition:transform 1.6s ${ease} .45s`)
      + '#__vaOpen .l{box-shadow:1px 0 0 rgba(0,0,0,.12),8px 0 26px rgba(0,0,0,.1);z-index:1}'
      + `#__vaOpen .l::before,#__vaOpen .r::before{content:"";position:absolute;inset:18px;border:1px solid ${metal};opacity:.7}#__vaOpen .l::before{right:0;border-right:0}#__vaOpen .r::before{left:0;border-left:0}`
      + sealCss(a, metal)
      + '#__vaOpen .s{margin:8px 0}#__vaOpen.is-open .s{transform:scale(1.18) rotate(-8deg);opacity:0;transition:transform .5s ease,opacity .45s ease}'
      + '#__vaOpen.is-open .l{transform:translateX(-101%)}#__vaOpen.is-open .r{transform:translateX(101%)}';
    case 'envelope': return base
      + `#__vaOpen{background:${groundOf(a, kind)};transition:opacity .7s ease 1.5s}`
      + `#__vaOpen .e{position:relative;width:min(80vw,380px);aspect-ratio:3/2;background:${deep};border-radius:6px;box-shadow:0 24px 60px rgba(0,0,0,.28);perspective:900px;transition:transform 1s ${ease} .9s}`
      + `#__vaOpen .e .p{position:absolute;left:6%;right:6%;top:8%;bottom:6%;background:${light};border-radius:3px;transition:transform 1.1s ${ease} .6s}`
      + `#__vaOpen .e .n{position:absolute;inset:0;background:linear-gradient(160deg,${lit},${deep});clip-path:polygon(0 0,50% 56%,100% 0,100% 100%,0 100%);border-radius:6px}`
      + `#__vaOpen .e .f{position:absolute;left:0;right:0;top:0;height:62%;background:linear-gradient(180deg,${fold},${lit});clip-path:polygon(0 0,100% 0,50% 100%);transform-origin:50% 0;transition:transform .8s ${ease};z-index:2}`
      + sealCss(a, metal)
      + '#__vaOpen .e .s{position:absolute;left:50%;top:60%;margin:-39px 0 0 -39px;z-index:3;transition:opacity .3s ease,transform .3s ease}'
      + '#__vaOpen .w{display:grid;justify-items:center;gap:6px}'
      + '#__vaOpen b,#__vaOpen u{transition:opacity .4s ease}#__vaOpen.is-open b,#__vaOpen.is-open u{opacity:0;animation:none}'
      + '#__vaOpen.is-open{opacity:0}#__vaOpen.is-open .s{opacity:0;transform:scale(.7)}#__vaOpen.is-open .f{transform:rotateX(180deg);z-index:0}#__vaOpen.is-open .p{transform:translateY(-58%) scale(1.04)}#__vaOpen.is-open .e{transform:translateY(16vh)}';
    default: return base + `#__vaOpen{background:${groundOf(a, kind)};transition:opacity 1.1s ease .25s}#__vaOpen.is-open{opacity:0}`;
  }
}

function sealCss(a: Anchors, metal: string): string {
  const wax = lchToHex({ ...a.accent, l: Math.min(a.accent.l, 0.56) });
  const rim = lchToHex({ ...a.accent, l: Math.min(a.accent.l, 0.56) - 0.09 });
  return `#__vaOpen .s{width:78px;height:78px;border-radius:47% 53% 51% 49%/52% 48% 53% 47%;display:grid;place-items:center;background:radial-gradient(circle at 36% 30%,${metal},${wax} 58%,${rim});color:#fff8ea;font-family:var(--lk-display);font-size:25px;line-height:1;box-shadow:0 5px 14px rgba(0,0,0,.32),inset 0 0 0 5px ${rim}55,inset 0 2px 5px rgba(255,255,255,.35)}`;
}
