import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';
import { checkWording, stripExempt } from './wording-rules';

const root = new URL('../../', import.meta.url).pathname;
const read = (p: string): string => readFileSync(join(root, p), 'utf8');

/** The documents a judge reads (Req 38.1). */
const DOCUMENTS = [
  'README.md',
  'proxy/README.md',
  ...readdirSync(join(root, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`),
  ...readdirSync(join(root, '.kiro/steering')).filter((f) => f.endsWith('.md')).map((f) => `.kiro/steering/${f}`),
];

/** Documents and screens with no uncontracted negative at all (Req 38.2). */
const STRICT_DOCUMENTS = ['README.md', 'docs/submission.md', 'docs/kiro-usage.md'];

describe('the checker', () => {
  it('accepts plain wording', () => {
    expect(checkWording("The page doesn't run the lesson. It shows the source. Archive speed varies from 2.5 s to 16.9 s.")).toEqual([]);
  });

  it('flags each rule', () => {
    const bad: [string, RegExp][] = [
      ['It does not run. It is not fast. They are not here.', /3 uncontracted negatives/],
      ['The archive is not slow, but the page is.', /not X but Y/],
      ['We chose A rather than B.', /rather than/],
      ['The copy fails, which is why we ask.', /which is why/],
      ['It is usually slow. It is typically late. It is roughly 5 s.', /3 frequency/],
      ['It genuinely works.', /sincerity/],
      ['A reliable copy.', /trust adjective/],
      ['That is worth knowing.', /value-judgement/],
      ['A non-negotiable step.', /non-negotiable/],
      ['The file carries the code.', /carries/],
      ['The page is built around one idea.', /built around/],
      ['It takes 2\u20133 s.', /en dash/],
      ['Why does it fail? Timing. Next.', /answered in the next word/],
      ['It tends to stall. It depends on load. It tends to retry.', /tends to/],
      ['One \u2014 two sentences.', /em dashes/],
    ];
    for (const [text, expected] of bad) expect(checkWording(text).join(' | '), text).toMatch(expected);
  });

  it('ignores code, comments and marked blocks, and checks table cells', () => {
    const text = [
      'Plain text.',
      '```',
      'does not, is not, are not \u2013 carries',
      '```',
      'The error `TypeError: it is not a function` is quoted.',
      '| row | `it is not rather than` |',
      '<!-- it does not -->',
      '<!-- wording:exempt -->',
      'It was not, it does not carry rather than.',
      '<!-- /wording:exempt -->',
    ].join('\n');
    expect(checkWording(text)).toEqual([]);
    expect(stripExempt(text)).not.toContain('rather');
  });

  it('checks table cells like prose', () => {
    const row = (cell: string): string => `| Hook | ${cell} |\n| --- | --- |`;
    expect(checkWording(row('It does not run. It is not fast. They are not here.')).join(' | ')).toMatch(/3 uncontracted negatives/);
    expect(checkWording(row('does not'))).toEqual([]);
    expect(checkWording(row('Fires after a save, rather than before.')).join(' | ')).toMatch(/rather than/);
    // Four negatives spread over two cells and two rows still count together.
    const four = ['| A | The hook does not fire |', '| B | The file is not read |', '| C | A run was not logged |', '| D | A test is not run |'].join('\n');
    expect(checkWording(four).join(' | ')).toMatch(/4 uncontracted negatives/);
  });

  it('strict mode refuses every uncontracted negative, and accepts contractions', () => {
    for (const bad of ['It does not run.', 'They were not kept.', 'It cannot run.', 'We could not read it.', 'It has not run.', 'You must not stop.']) {
      expect(checkWording(bad, { strict: true }).join(' | '), bad).toMatch(/uncontracted negatives \(none allowed\)/);
    }
    expect(checkWording("It doesn't run. They weren't kept. It can't run. We couldn't read it.", { strict: true })).toEqual([]);
    expect(checkWording('It does not run.')).toEqual([]);
  });

  it('allows "carry on" and two uncontracted negatives', () => {
    expect(checkWording('Lessons carry on. It does not stop. It is not done.')).toEqual([]);
  });
});

describe('documents a judge reads (Req 38)', () => {
  for (const path of DOCUMENTS) {
    it(path, () => {
      expect(checkWording(read(path), { strict: STRICT_DOCUMENTS.includes(path) }), path).toEqual([]);
    });
  }
});

/** Prose strings in code: string and template literals of 4 or more words, outside errors and logs. */
function proseStrings(source: string, fileName: string): string[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const out: string[] = [];
  const exemptCall = (n: ts.Node): boolean => {
    if (ts.isNewExpression(n) || ts.isCallExpression(n)) {
      const callee = n.expression.getText(file);
      return /^(Error|TypeError|RangeError|console\.\w+|must|require|import)$/.test(callee) || /\.(querySelector(All)?|getElementById|setAttribute|addEventListener|matches|closest)$/.test(callee);
    }
    return false;
  };
  const visit = (n: ts.Node, skip: boolean): void => {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || ts.isThrowStatement(n) || ts.isRegularExpressionLiteral(n)) return;
    const inner = skip || exemptCall(n);
    if (!inner && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n))) {
      const t = n.text;
      if (t.split(/\s+/).filter((w) => /[A-Za-z]/.test(w)).length >= 4 && !/[{};]/.test(t)) out.push(t);
      return;
    }
    if (!inner && ts.isTemplateExpression(n)) {
      const parts = [n.head.text, ...n.templateSpans.map((s) => s.literal.text)];
      const t = parts.join(' ');
      if (t.split(/\s+/).filter((w) => /[A-Za-z]/.test(w)).length >= 4 && !/[{};]/.test(t)) out.push(t);
    }
    ts.forEachChild(n, (c) => visit(c, inner));
  };
  visit(file, false);
  return out;
}

function listFiles(dir: string, ext: RegExp): string[] {
  const full = join(root, dir);
  return readdirSync(full).flatMap((name) => {
    const p = join(full, name);
    if (statSync(p).isDirectory()) return name === 'vendor' || name === 'fonts' || name === 'public' ? [] : listFiles(relative(root, p), ext);
    return ext.test(name) ? [relative(root, p)] : [];
  });
}

/** The visible text of a page: no scripts, styles or tags, attribute text for labels. */
function pageText(html: string): string {
  const attrs = [...html.matchAll(/\b(?:aria-label|title|placeholder|alt)="([^"]*)"/g)].map((m) => m[1]);
  const body = html
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&mdash;/g, '\u2014')
    .replace(/&ndash;/g, '\u2013')
    .replace(/&amp;/g, '&');
  return [body, ...attrs].join('\n');
}

describe('strings the app and the Runner show (Req 38)', () => {
  const codeFiles = [...listFiles('app/src', /\.ts$/), ...listFiles('core/src', /\.ts$/)].filter((f) => !f.endsWith('.d.ts'));
  it('finds the source files', () => {
    expect(codeFiles.length).toBeGreaterThan(30);
  });
  for (const file of codeFiles) {
    it(file, () => {
      const strings = proseStrings(read(file), file);
      expect(checkWording(strings.join('\n'), { strict: true }), `${file}\n${strings.join('\n')}`).toEqual([]);
    });
  }
  for (const file of ['app/index.html', 'app/runner.html', 'app/html-runner.html']) {
    it(file, () => {
      expect(checkWording(pageText(read(file)), { strict: true }), file).toEqual([]);
    });
  }
  describe('the built page (Req 38.8)', () => {
    // dist/index.html is rebuilt when it is missing or older than the sources it comes from.
    beforeAll(() => {
      const built = join(root, 'dist/index.html');
      const stale = !existsSync(built) || statSync(built).mtimeMs < Math.max(statSync(join(root, 'app/index.html')).mtimeMs, statSync(join(root, 'core/src/product.ts')).mtimeMs);
      if (stale) execSync('npm run build:manual', { cwd: root, stdio: 'ignore' });
    }, 240_000);
    it('dist/index.html has no uncontracted negative and follows the other rules', () => {
      const html = read('dist/index.html');
      expect(html).not.toContain('__PRODUCT_NAME__');
      expect(checkWording(pageText(html), { strict: true }), 'dist/index.html').toEqual([]);
    });
    it('the page states no recovery rate for embeds in general (Req 26)', () => {
      const text = pageText(read('dist/index.html')).replace(/\s+/g, ' ');
      expect(text).not.toMatch(/most (dead )?embeds|cannot be recovered|can't be recovered|were not kept|60 embed IDs|9 of those 41/i);
    });
  });
  it('all screens together use no en dash and at most 3 em dashes per 1000 words', () => {
    const all = codeFiles.flatMap((f) => proseStrings(read(f), f)).join('\n') + pageText(read('app/index.html')) + pageText(read('app/runner.html')) + pageText(read('app/html-runner.html'));
    expect(all).not.toContain('\u2013');
    const words = all.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
    expect((all.match(/\u2014/g) ?? []).length).toBeLessThanOrEqual((words * 3) / 1000);
  });
});
