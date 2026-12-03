// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bringBackLines, bringBackSummary, renderBringBack } from '../../app/src/ui/bring-back';

const manifest = JSON.parse(readFileSync(join(__dirname, '..', '..', 'app', 'public', 'index', 'manifest.json'), 'utf8')) as { totalsByType: Record<string, number> };

describe('what the page can bring back (Req 50.4)', () => {
  it('lists the nine types in the table order, with the manifest numbers', () => {
    const lines = bringBackLines(manifest.totalsByType).map((l) => l.text);
    expect(lines).toEqual([
      'python: runs on the Python runner (Skulpt). 7,601 captured IDs in the index.',
      'python3: runs on the Python runner (Skulpt); fidelity unknown. 4,457 captured IDs in the index.',
      'html: runs on the HTML runner (sandboxed frame). 1,103 captured IDs in the index.',
      'glowscript: read and offered as files, not run here. 1,122 captured IDs in the index.',
      'blocks: read and offered as files, not run here. 113 captured IDs in the index.',
      'pygame: read and offered as files, not run here. 329 captured IDs in the index.',
      'music: read and offered as files, not run here. 220 captured IDs in the index.',
      'java: read and offered as files, not run here. 456 captured IDs in the index.',
      'R: read and offered as files, not run here. 98 captured IDs in the index.',
    ]);
  });
  it('gives the two sums, and says a captured ID can still hold no lesson', () => {
    const t = bringBackSummary(manifest.totalsByType);
    expect(t).toContain('Of 15,499 captured IDs, 13,161 are of types this page runs and 2,338 are of types it reads and offers as files only.');
    expect(t).toContain('can still hold no lesson');
  });
  it('shows no number until the manifest is known', () => {
    expect(bringBackLines().every((l) => !/captured IDs/.test(l.text))).toBe(true);
    const ul = document.createElement('ul');
    const p = document.createElement('p');
    renderBringBack(ul, p);
    expect(ul.children).toHaveLength(9);
    expect(p.textContent).toBe('');
    renderBringBack(ul, p, manifest.totalsByType);
    expect(p.textContent).toContain('13,161');
  });
});
