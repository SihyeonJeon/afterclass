import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ROOT = new URL('../../', import.meta.url).pathname;
const APP = join(ROOT, 'app');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const SRC_TS = walk(join(APP, 'src')).filter((f) => /\.(ts|tsx)$/.test(f));
const APP_TS = [...SRC_TS, ...readdirSync(APP).filter((f) => f.endsWith('.ts')).map((f) => join(APP, f))];
const HTML = readdirSync(APP).filter((f) => f.endsWith('.html')).map((f) => join(APP, f));

const FORBIDDEN = ['innerHTML', 'outerHTML', 'insertAdjacentHTML'];

/**
 * Walks the syntax tree, so comments are never visited and regex literals or
 * strings containing quote characters cannot confuse the scan.
 */
function codeTokens(file: string): { identifiers: string[]; strings: string[] } {
  const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const identifiers: string[] = [];
  const strings: string[] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isIdentifier(n) || ts.isPrivateIdentifier(n)) identifiers.push(n.text);
    else if (ts.isStringLiteralLike(n)) strings.push(n.text);
    else if (ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) strings.push(n.text);
    else if (ts.isRegularExpressionLiteral(n)) strings.push(n.text);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return { identifiers, strings };
}

const rel = (f: string): string => relative(ROOT, f);

describe('source scan: HTML injection sinks (Req 13.9)', () => {
  it('finds the app source files', () => {
    expect(SRC_TS.length).toBeGreaterThan(10);
    expect(HTML.length).toBeGreaterThanOrEqual(2);
  });

  it('no innerHTML, outerHTML or insertAdjacentHTML in code under app/src/', () => {
    const hits: string[] = [];
    for (const f of SRC_TS) {
      const { identifiers, strings } = codeTokens(f);
      for (const tok of FORBIDDEN) {
        if (identifiers.includes(tok) || strings.some((s) => s.includes(tok))) hits.push(`${rel(f)}: ${tok}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it('the scanner itself sees code uses and ignores comments', () => {
    const probe = (src: string) => {
      const sf = ts.createSourceFile('p.ts', src, ts.ScriptTarget.Latest, true);
      const ids: string[] = [];
      const v = (n: ts.Node): void => {
        if (ts.isIdentifier(n)) ids.push(n.text);
        ts.forEachChild(n, v);
      };
      v(sf);
      return ids;
    };
    expect(probe('// el.innerHTML = 1\n/* outerHTML */ const a = /"/g;')).not.toContain('innerHTML');
    expect(probe('el.innerHTML = x;')).toContain('innerHTML');
    expect(probe('el.insertAdjacentHTML("a", b);')).toContain('insertAdjacentHTML');
  });
});

/** Hosts that may appear as link or namespace constants. Anything else is third-party. */
const ALLOWED_HOSTS = new Set(['trinket.io', 'web.archive.org', 'www.w3.org']);
const URL_RE = /https?:\/\/[^\s"'`<>)\]]+/g;

/**
 * The live check's host. It is the one third-party request the main page makes (Req 25.7), so
 * only the note that tells the visitor about it may spell its address.
 */
const LIVE_CHECK_HOST_FILES = ['app/src/ui/paste.ts'];

function badUrls(texts: string[], extraAllowed: readonly string[] = []): string[] {
  const bad: string[] = [];
  for (const t of texts) {
    for (const m of t.match(URL_RE) ?? []) {
      let host = '';
      try {
        host = new URL(m).hostname;
      } catch {
        host = m;
      }
      if (!ALLOWED_HOSTS.has(host) && !extraAllowed.includes(host)) bad.push(m);
    }
  }
  return bad;
}

describe('source scan: no third-party loads', () => {
  it('HTML pages load scripts and styles only from relative paths', () => {
    const problems: string[] = [];
    for (const f of HTML) {
      const html = readFileSync(f, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
      for (const m of html.matchAll(/<(?:script|link|img|iframe|source)\b[^>]*>/gi)) {
        const attr = /\b(?:src|href)\s*=\s*["']?([^"'\s>]+)/i.exec(m[0]);
        if (attr && /^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(attr[1]!)) problems.push(`${rel(f)}: ${m[0]}`);
      }
      problems.push(...badUrls([html]).map((u) => `${rel(f)}: ${u}`));
    }
    expect(problems).toEqual([]);
  });

  it('string literals in app code name only Trinket, Wayback or namespace hosts', () => {
    const problems: string[] = [];
    for (const f of APP_TS) {
      problems.push(...badUrls(codeTokens(f).strings, LIVE_CHECK_HOST_FILES.includes(rel(f)) ? ['archive.org'] : []).map((u) => `${rel(f)}: ${u}`));
    }
    expect(problems).toEqual([]);
  });

  it('the live check host appears in app code only in the visitor-facing note', () => {
    const files = APP_TS.filter((f) => codeTokens(f).strings.some((t) => /https?:\/\/archive\.org/.test(t)));
    expect(files.map(rel)).toEqual(LIVE_CHECK_HOST_FILES);
  });

  it('app code does not create script elements or import from a URL', () => {
    const problems: string[] = [];
    for (const f of APP_TS) {
      const { strings } = codeTokens(f);
      if (strings.some((s) => /^https?:\/\//.test(s) && /\.m?js(\?|$)/.test(s))) problems.push(`${rel(f)}: remote script URL`);
    }
    expect(problems).toEqual([]);
  });
});
