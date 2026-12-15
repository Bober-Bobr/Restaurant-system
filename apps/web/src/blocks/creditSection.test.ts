import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BlockList, VConnectCredit, creditColors, findVcBlock, type RenderCtx } from './BlockRenderer';
import { contrastRatio, inkFor, isHexColor, legibleOn, parseHex, toHex6 } from './contrast';
import { BLOCK_DEFS, createBlock, type Block } from './types';

const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

describe('contrast arithmetic', () => {
  it('reads #rgb and #rrggbb, and nothing else', () => {
    expect(parseHex('#fff')).toEqual([255, 255, 255]);
    expect(parseHex('1a1817')).toEqual([26, 24, 23]);
    for (const bad of ['', '#ff', '#ff00', 'red', 'rgb(0,0,0)', 'var(--x)', null, undefined]) expect(parseHex(bad)).toBeNull();
    expect(isHexColor('#ABC')).toBe(true);
    expect(isHexColor('#ff00')).toBe(false);
    expect(toHex6('#abc')).toBe('#aabbcc');
  });

  it('measures WCAG contrast', () => {
    expect(contrastRatio('#000', '#fff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777', '#777')).toBeCloseTo(1, 5);
    expect(contrastRatio('#000', 'nope')).toBeNull();
  });

  it('keeps a colour that reads and replaces one that does not', () => {
    expect(legibleOn('#faf7f0', '#1a1817')).toBe('#1a1817');
    expect(legibleOn('#f3ead8', '#ffffff')).toBe(inkFor('#f3ead8'));
    expect(inkFor('#101010')).toBe('#f5f5f5');
    expect(inkFor('#faf7f0')).toBe('#1a1a1a');
  });
});

// The five grounds the reported defect was reproduced on in a browser: three of
// them lost "Website developed by" and "V-CONNECT" into the background.
const SCENARIOS = [
  { name: 'beige page, dark text', pageBg: '#faf7f0', pageText: '#1a1817', hasBgImage: false },
  { name: 'dark page, light text', pageBg: '#101010', pageText: '#f4efe4', hasBgImage: false },
  { name: 'light page, white text chosen for a hero photo', pageBg: '#f3ead8', pageText: '#ffffff', hasBgImage: false },
  { name: 'light background photo, automatic text', pageBg: '#faf7f0', pageText: '#f5f5f5', hasBgImage: true },
  { name: 'mid-tone page, near-tone text', pageBg: '#8a7356', pageText: '#a08a6c', hasBgImage: false },
];

describe('the closing section can always be read', () => {
  for (const s of SCENARIOS) {
    it(s.name, () => {
      const look = creditColors(s);
      const ground = look.band ?? s.pageBg;
      expect(contrastRatio(look.ink, ground)).toBeGreaterThanOrEqual(3);
    });
  }

  it('keeps the page text colour wherever it already reads', () => {
    expect(creditColors(SCENARIOS[0]).ink).toBe('#1a1817');
    expect(creditColors(SCENARIOS[1]).ink).toBe('#f4efe4');
  });

  it('lays a solid band over a background photo, and none otherwise', () => {
    expect(creditColors(SCENARIOS[3]).band).toBe('#faf7f0');
    expect(creditColors(SCENARIOS[0]).band).toBeNull();
  });

  it("honours the maker's own colours exactly, even an unreadable pair", () => {
    const look = creditColors({ ...SCENARIOS[0], props: { bandColor: '#203040', textColor: '#223344', elementColor: '#ff0000' } });
    expect(look).toEqual({ band: '#203040', ink: '#223344', chip: '#ff0000' });
  });

  it('measures against the chosen band, not the page', () => {
    const look = creditColors({ ...SCENARIOS[0], props: { bandColor: '#101820' } });
    expect(contrastRatio(look.ink, '#101820')).toBeGreaterThanOrEqual(3);
  });

  it('ignores a half-typed colour rather than drawing with it', () => {
    const look = creditColors({ ...SCENARIOS[1], props: { bandColor: '#20', textColor: '#ff' } });
    expect(look.band).toBeNull();
    expect(look.ink).toBe('#f4efe4');
  });
});

describe('the closing section is drawn from its block', () => {
  const block = (props: Record<string, unknown>, hidden = false): Block => ({ ...createBlock('vccontact'), props: { phone: '', telegram: '', instagram: '', ...props }, hidden });
  const strings = { title: 'Contact', call: 'Call', telegram: 'Telegram', instagram: 'Instagram' };
  const render = (b: Block | null) => renderToStaticMarkup(h(VConnectCredit, {
    label: 'Developed by', contact: { phone: '+998', telegram: '@vc', instagram: '' }, block: b,
    pageText: '#f4efe4', pageBg: '#101010', hasBgImage: false, strings,
  }));

  it('its text, chip and band colours reach the markup', () => {
    // On the published plaque these used to be dropped: the page drew the
    // contact card in the page colour whatever the block said.
    const html = render(block({ textColor: '#ff0000', elementColor: '#0000ff', bandColor: '#203040' }));
    expect(html).toContain('background:#203040');
    expect(html).toContain('color:#ff0000');
    expect(html).toContain('background:#0000ff');
  });

  it('its fonts reach the markup', () => {
    const html = render(block({ bodyFont: 'montserrat' }));
    expect(html).toMatch(/--blk-font-b:[^;"]*Montserrat/);
  });

  it('a hidden block is not the look', () => {
    expect(findVcBlock([block({ bandColor: '#203040' }, true)])).toBeNull();
  });

  it('offers a background field, and the block is never drawn in the flow', () => {
    expect(BLOCK_DEFS.vccontact.fields.some((f) => f.key === 'bandColor' && f.type === 'color')).toBe(true);
    expect(renderToStaticMarkup(h(BlockList, { blocks: [block({ phone: '1' })], ctx: { accent: '#c8a97a' } }))).toBe('');
  });
});

describe('every page draws the closing section the same way', () => {
  // Three callers used to assemble the footer and the card themselves, each
  // passing the page's text colour straight through — the defect itself.
  for (const file of ['../vconnect/PublicPlaquePage.tsx', '../pages/PublicInvitationPage.tsx', './BlockEditor.tsx']) {
    it(file, () => {
      const code = src(file);
      expect(code).toContain('<VConnectCredit');
      expect(code).not.toMatch(/<VConnectContact\b/);
      expect(code).not.toMatch(/<VConnectFooter[^>]*color=\{ctx\.text\}/);
    });
  }

  it('the published plaque falls back to the studio-wide contacts, as the preview does', () => {
    expect(src('../vconnect/PublicPlaquePage.tsx')).toMatch(/useFlyerContact\(plaque\?\.blocks\)/);
  });

  it('the editor keeps the closing-section block out of the flow, where it could be 0px tall', () => {
    expect(src('./BlockEditor.tsx')).toMatch(/filter\(\(\{ b \}\) => !\(hasCredit && b\.type === 'vccontact'\)\)/);
  });
});

describe('text that vanished into its own surface', () => {
  const ctx: RenderCtx = { accent: '#3a2a1a', text: '#f4efe4', textScale: 1 };
  const render = (type: Block['type'], props: Record<string, unknown>) => {
    const b = createBlock(type);
    b.props = { ...b.props, ...props };
    return renderToStaticMarkup(h(BlockList, { blocks: [b], ctx }));
  };

  it('a dark accent no longer writes a dark label on the black button', () => {
    const html = render('button', { label: 'MENU' });
    expect(html).not.toContain('color:#3a2a1a');
    expect(html).toContain('color:#f5f5f5');
  });

  it('a readable accent is left exactly as it was', () => {
    const b = createBlock('button');
    b.props = { ...b.props, label: 'MENU' };
    const html = renderToStaticMarkup(h(BlockList, { blocks: [b], ctx: { ...ctx, accent: '#d8b26a' } }));
    expect(html).toContain('color:#d8b26a');
  });

  it("the promo caption is dark on the promo's white card, whatever the page text", () => {
    const html = render('promo', { subtitle: 'gift', code: '' });
    expect(html).toMatch(/color:#1a1a1a[^>]*>gift</);
  });

  it("the image block's countdown caption takes the block's text colour", () => {
    const html = render('image', { url: 'https://example.com/a.jpg', timer: true, timerLabel: 'SOON', textColor: '#ff0000' });
    expect(html).toMatch(/color:#ff0000[^>]*>SOON</);
  });
});
