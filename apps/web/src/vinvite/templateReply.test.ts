import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RICH_TEMPLATES } from './templates';

// A sandboxed frame may not submit a form unless it is told it may, and the
// refusal comes BEFORE the submit event: the template's own handler, which
// cancels the submit and posts the answer to the page above, never ran. So no
// guest using Chrome could reply to any invitation, and nothing said so.
describe('a guest’s reply', () => {
  it('is allowed out of the frame', () => {
    const source = readFileSync(new URL('./templates/RichRenderer.tsx', import.meta.url), 'utf8');
    const sandbox = /\n\s+sandbox="([^"]+)"/.exec(source)?.[1]?.split(' ') ?? [];
    expect(sandbox).toContain('allow-forms');
    // The other half of the bargain: with this one the frame could reach the
    // signed-in page around it.
    expect(sandbox).not.toContain('allow-same-origin');
  });

  it('is never a real submit, which would load a page in place of the invitation', () => {
    for (const t of RICH_TEMPLATES) {
      expect(t.html, t.id).not.toMatch(/<form[^>]*\saction=/);
      const handler = /addEventListener\('submit'[\s\S]{0,200}/.exec(t.html)?.[0] ?? '';
      expect(handler, t.id).toContain('preventDefault');
    }
  });
});
