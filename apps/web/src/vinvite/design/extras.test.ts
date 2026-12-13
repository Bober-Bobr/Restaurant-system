import { describe, expect, it } from 'vitest';
import {
  LINES, addLine, addPicture, addSticker, copyExtra, dropExtra, patchExtra, restack, sampleOf,
} from '../editor/extras';
import { contrast } from '../templateBrand';
import { RICH_TEMPLATES } from '../templates';
import { ADMIN_RUNTIME } from '../templates/adminRuntime';
import { EDIT_RUNTIME } from '../templates/editRuntime';
import { OPENINGS, type AdminLayer } from '../templates/types';
import { dressHtml } from './dress';
import { FACES } from './fontPairs';
import { LOOKS } from './looks';
import { openingCss } from './opening';
import { anchorsOf } from './recolor';
import { STICKERS, STICKER_GROUPS, getSticker } from './stickers';

const at = { section: 'hero', y: 42 };
const start = (): AdminLayer => addLine({}, at, 'hand', () => 0.42).layer;

describe('laying things over a section', () => {
  it('puts a thing where the visitor is looking, and the next one beside it', () => {
    const one = start();
    const two = addSticker(one, at, STICKERS[0]!, () => 0.7).layer;
    const [a, b] = two.elements!;
    expect(a).toMatchObject({ type: 'text', anchor: 'hero', col: true, x: 50, y: 42 });
    expect([b!.x, b!.y]).not.toEqual([a!.x, a!.y]);
  });

  it('never changes the layer it was given', () => {
    const one = start();
    const frozen = JSON.stringify(one);
    const eid = one.elements![0]!.id;
    addPicture(one, at, '/a.jpg'); patchExtra(one, eid, { x: 1 }); copyExtra(one, eid); dropExtra(one, eid); restack(one, eid, 'front');
    expect(JSON.stringify(one)).toBe(frozen);
  });

  it('leaves no trace once the last one is taken away', () => {
    // An empty list would still count as a changed design.
    const one = start();
    expect(JSON.stringify(dropExtra(one, one.elements![0]!.id))).toBe('{}');
  });

  it('copies the words rather than sharing them', () => {
    const one = start();
    const made = copyExtra(one, one.elements![0]!.id, () => 0.9)!;
    made.layer.elements![1]!.text!.ru = 'другое';
    expect(made.layer.elements![0]!.text!.ru).toBe(LINES.hand.text.ru);
    expect(made.id).not.toBe(one.elements![0]!.id);
  });

  it('brings one over the others in its own section only', () => {
    let l = addSticker(start(), at, STICKERS[0]!, () => 0.7).layer;
    l = addSticker(l, { section: 'story', y: 10 }, STICKERS[1]!, () => 0.8).layer;
    l = patchExtra(l, l.elements![2]!.id, { z: 99 });
    const up = restack(l, l.elements![0]!.id, 'front').elements!;
    expect(up[0]!.z!).toBeGreaterThan(up[1]!.z ?? 5);
    expect(up[0]!.z!).toBeLessThan(99);
  });

  it('knows a line that still says what it came with', () => {
    expect(sampleOf({ ...LINES.note.text })).toBe(LINES.note.text);
    expect(sampleOf({ ru: 'Своё' })).toBeUndefined();
  });

  it('starts every line in a face that exists', () => {
    for (const l of Object.values(LINES)) expect(['display', 'body', ...FACES.map((f) => f.key)]).toContain(l.font);
  });
});

describe('the stickers', () => {
  it('are whole drawings, each under its own name, with some in every group', () => {
    expect(new Set(STICKERS.map((s) => s.key)).size).toBe(STICKERS.length);
    for (const g of STICKER_GROUPS) expect(STICKERS.filter((s) => s.group === g).length, g).toBeGreaterThan(4);
    for (const s of STICKERS) {
      expect(getSticker(s.key)).toBe(s);
      expect(s.drawing.parts.length, s.key).toBeGreaterThan(0);
      for (const p of s.drawing.parts) expect(p.d, s.key).toMatch(/^M[\dMLHVCSQTAZmlhvcsqtaz\s,.\-]+$/);
    }
  });
});

describe('openings', () => {
  const kinds = OPENINGS.filter((k) => k !== 'none');

  it('cover the page from its first paint, and uncover it by themselves if the script never runs', () => {
    for (const kind of OPENINGS) {
      const head = dressHtml(RICH_TEMPLATES[0]!.html, { opening: { kind } }, false).split('</head>')[0]!;
      expect(head, kind).toContain('html:not(.va-ready)::before');
      expect(head, kind).toContain('vaCoverAway .5s 5s forwards');
    }
  });

  it('are not there in the editor, nor when none was chosen', () => {
    for (const t of RICH_TEMPLATES) {
      expect(dressHtml(t.html, {}, false), t.id).not.toContain('va-ready)::before');
      expect(dressHtml(t.html, { opening: { kind: 'doors' } }, true), t.id).not.toContain('va-ready)::before');
    }
  });

  it('can be read in every template, in its own colours and in every look', () => {
    for (const t of RICH_TEMPLATES) {
      for (const html of [t.html, ...LOOKS.map((l) => dressHtml(t.html, { look: { palette: l.palette } }, false))]) {
        const a = anchorsOf(html);
        for (const kind of kinds) {
          const css = openingCss(a, kind);
          expect(css, t.id).not.toMatch(/NaN|undefined/);
          const ink = /color:(#[0-9a-f]{6})\}/.exec(css)![1]!;
          const ground = {
            envelope: /#__vaOpen\{background:(#[0-9a-f]{6})/, seal: /width:50\.2%;background:(#[0-9a-f]{6})/,
            fade: /#__vaOpen\{background:(#[0-9a-f]{6})/, doors: /padding:22px 34px;background:(#[0-9a-f]{6})/,
            curtain: /26px,(#[0-9a-f]{6}) 38px/,
          }[kind as 'envelope'];
          expect(contrast(ink, ground.exec(css)![1]!), `${t.id} ${kind}`).toBeGreaterThan(4.5);
        }
      }
    }
  });
});

describe('the scripts that go into the page', () => {
  it('parse, and carry nothing a template literal would have eaten', () => {
    for (const code of [ADMIN_RUNTIME, EDIT_RUNTIME]) {
      expect(() => new Function(code)).not.toThrow();
      expect(code).not.toContain('</script');
    }
  });

  it('send a guest none of the editor', () => {
    for (const w of ['vinvite:element', 'data-va-grip', 'vinvite:view']) expect(ADMIN_RUNTIME).not.toContain(w);
  });
});
