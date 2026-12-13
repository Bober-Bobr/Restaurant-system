import { describe, expect, it } from 'vitest';
import { getTemplate, RICH_TEMPLATES } from '../templates';
import type { AdminLayer, Pick } from '../templates/types';
import { clampPanel, PANEL_W } from '../editor/panelWidth';
import { dressHtml } from './dress';
import { takeLook, putOnLook, takeOffDesign } from './myLooks';
import { patchText, textKey, textSelector, textsCss } from './textLooks';

const rect = { x: 0, y: 0, w: 1, h: 1 };
const at = (p: Partial<Pick>): Pick => ({ kind: 'text', id: 'couple.groom', rect, ...p });

describe('a pressed line is named by its mark and its section', () => {
  it('reads the three marks', () => {
    expect(textKey(at({ section: 'hero' }))).toBe('hero|bind=couple.groom');
    expect(textKey(at({ id: 'name:groom', section: 'hero' }))).toBe('hero|name=groom');
    expect(textKey(at({ kind: 'word', id: 'rsvp_title' }))).toBe('|t=rsvp_title');
    expect(textKey(at({ kind: 'photo' }))).toBeNull();
    expect(textKey(null)).toBeNull();
  });
  it('turns the key back into a selector', () => {
    expect(textSelector('hero|bind=couple.groom')).toBe('#hero [data-bind="couple.groom"]');
    expect(textSelector('|t=rsvp_title')).toBe('[data-t="rsvp_title"]');
  });
  it('admits nothing that could break out of a stylesheet', () => {
    expect(textKey(at({ id: 'x"]{}body{display:none' }))).toBeNull();
    expect(textKey(at({ section: 'a b{', id: 'ok' }))).toBe('|bind=ok');
    for (const bad of ['hero|bind=a"]', 'hero|css=a', '}|bind=a', 'hero|bind=a{b}']) expect(textSelector(bad)).toBeNull();
    const css = textsCss({ texts: { 'hero|bind=a"]{}': { colour: '#ff0000' }, 'hero|bind=b': { colour: 'red;}body{', font: 'x;}' } } });
    expect(css).toBe('');
  });
});

describe('the rules', () => {
  it('writes colour, face and marks on the line and its letters', () => {
    const css = textsCss({ texts: { 'hero|bind=a': { colour: 'accent', font: 'display', weight: 'bold', italic: false, upper: true, spacing: 0.12 } } });
    expect(css).toContain('#hero [data-bind="a"],#hero [data-bind="a"] *{');
    expect(css).toContain('color:var(--lk-accent)!important');
    expect(css).toContain('-webkit-text-fill-color:var(--lk-accent)!important');
    expect(css).toContain('font-family:var(--lk-display)!important');
    expect(css).toContain('font-weight:700!important');
    expect(css).toContain('font-style:normal!important');
    expect(css).toContain('text-transform:uppercase!important');
    expect(css).toContain('letter-spacing:0.12em!important');
  });
  it('sizes and aligns the line itself, within bounds', () => {
    const css = textsCss({ texts: { 'hero|bind=a': { size: 9, align: 'right' } } });
    expect(css).toBe('#hero [data-bind="a"]{zoom:2.2;text-align:right!important}');
  });
  it('an emptied style leaves nothing behind', () => {
    let l: AdminLayer = patchText({}, 'hero|bind=a', { colour: '#112233' });
    expect(l.texts).toEqual({ 'hero|bind=a': { colour: '#112233' } });
    l = patchText(l, 'hero|bind=a', { colour: undefined });
    expect(l.texts).toBeUndefined();
    expect(patchText({ texts: { k: { italic: true } } }, 'k', null).texts).toBeUndefined();
  });
});

describe('on every template', () => {
  it('a styled line reaches the page, its face is fetched, and the look names exist', () => {
    for (const t of RICH_TEMPLATES) {
      const layer: AdminLayer = { texts: { '|t=x': { colour: 'accent', font: 'playfair' } } };
      const out = dressHtml(t.html, layer, false);
      expect(out, t.id).toContain('<style id="__lkSections">');
      expect(out, t.id).toContain('[data-t="x"]');
      expect(out, t.id).toMatch(/--lk-accent:#[0-9a-f]{6}/);
      expect(out, t.id).toContain('id="__lkFaces"');
    }
  });
  it('a saved look carries line styles on its own template, and the original design drops them', () => {
    const t = getTemplate('wedding-paris')!;
    const layer: AdminLayer = { texts: { 'hero|bind=a': { italic: true } } };
    const look = takeLook(layer, t);
    expect(putOnLook({}, look, t).texts).toEqual(layer.texts);
    expect(takeOffDesign(layer, t).texts).toBeUndefined();
  });
});

describe('the panel width', () => {
  it('stays between its bounds and leaves the invitation room', () => {
    expect(clampPanel(100, 1920)).toBe(PANEL_W.min);
    expect(clampPanel(5000, 1920)).toBe(PANEL_W.max);
    expect(clampPanel(700, 1100)).toBe(1100 - 92 - 380);
    expect(clampPanel(NaN, 1920)).toBe(PANEL_W.normal);
    expect(clampPanel(700, 600)).toBe(PANEL_W.min);
  });
});
