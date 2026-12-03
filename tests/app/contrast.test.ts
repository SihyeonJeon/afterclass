import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../../app/src/theme/tokens.css', import.meta.url), 'utf8');

function tokens(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of css.matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]!] = m[2]!;
  return out;
}

function luminance(hex: string): number {
  const ch = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

export function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const t = tokens();

describe('theme token contrast', () => {
  it('parses the expected tokens', () => {
    for (const k of ['bg', 'surface', 'fg', 'muted', 'border', 'accent', 'focus', 'mark', 'danger', 'haunt-bg', 'haunt-fg', 'haunt-glow', 'haunt-edge', 'accent-ink', 'dead']) {
      expect(t[k], k).toBeDefined();
    }
  });

  const text: Array<[string, string]> = [
    ['fg', 'bg'], ['fg', 'surface'], ['muted', 'bg'], ['muted', 'surface'],
    ['accent', 'bg'], ['accent', 'surface'], ['danger', 'bg'], ['danger', 'haunt-bg'],
    ['fg', 'mark'], ['haunt-fg', 'haunt-bg'], ['haunt-glow', 'haunt-bg'],
    ['accent-ink', 'accent'], ['dead', 'haunt-bg'], ['haunt-glow', 'surface'], ['danger', 'surface'],
  ];
  it.each(text)('text %s on %s is at least 4.5:1', (fg, bg) => {
    expect(ratio(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(4.5);
  });

  const nonText: Array<[string, string]> = [
    ['border', 'bg'], ['border', 'surface'], ['accent', 'bg'], ['accent', 'surface'],
    ['focus', 'bg'], ['focus', 'surface'], ['focus', 'haunt-bg'],
    ['haunt-edge', 'bg'], ['danger', 'bg'], ['dead', 'haunt-bg'],
  ];
  it.each(nonText)('border/indicator %s against %s is at least 3:1', (fg, bg) => {
    expect(ratio(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(3);
  });
});
