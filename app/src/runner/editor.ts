/**
 * Dependency-free multi-file code editor for the Runner (Req 5.1, 5.8, 6.4, 13).
 *
 * One labelled <textarea> per file, an ARIA tab list of file names, a line-number
 * gutter synced to scrolling, and markLine() to flag and focus a line.
 * All archived/lesson values are assigned with textContent / .value only.
 * The pure helpers at the top are DOM-free so they can be unit tested.
 */

import type { LessonFile } from '../../../core/src/types';

// ---------------------------------------------------------------------------
// Pure helpers (no DOM)
// ---------------------------------------------------------------------------

/** Number of lines in `text`. Empty text is one line. Lines are split on "\n". */
export function countLines(text: string): number {
  let n = 1;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
}

/** Clamp a 1-based line number into [1, countLines(text)]. Non-finite values give 1. */
export function clampLine(text: string, line: number): number {
  if (!Number.isFinite(line)) return 1;
  const l = Math.trunc(line);
  return Math.min(Math.max(l, 1), countLines(text));
}

/** Offset of the first character of the 1-based `line` (clamped). */
export function lineStartOffset(text: string, line: number): number {
  const target = clampLine(text, line);
  let current = 1;
  let i = 0;
  while (current < target) {
    const nl = text.indexOf('\n', i);
    if (nl === -1) break;
    i = nl + 1;
    current++;
  }
  return i;
}

/** [start, end) offsets of the 1-based `line` (clamped), excluding the newline. */
export function lineRange(text: string, line: number): { start: number; end: number } {
  const start = lineStartOffset(text, line);
  const nl = text.indexOf('\n', start);
  return { start, end: nl === -1 ? text.length : nl };
}

/** Gutter text: "1\n2\n...\nN" for N = countLines(text). */
export function gutterText(text: string): string {
  const n = countLines(text);
  const parts: string[] = new Array<string>(n);
  for (let i = 0; i < n; i++) parts[i] = String(i + 1);
  return parts.join('\n');
}

/** Index of the next tab for an arrow/Home/End key, or null if the key is not handled. */
export function nextTabIndex(current: number, count: number, key: string): number | null {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (current + 1) % count;
    case 'ArrowLeft':
    case 'ArrowUp':
      return (current - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// DOM editor
// ---------------------------------------------------------------------------

export interface EditorOptions {
  /** When true, textareas are read-only (unsupported lesson types, Req 6.4). */
  readOnly?: boolean;
  /** Called after any edit. */
  onChange?: () => void;
}

export interface Editor {
  readonly element: HTMLElement;
  setFiles(files: readonly LessonFile[]): void;
  /** Current (edited) contents, in tab order. */
  getFiles(): LessonFile[];
  setReadOnly(readOnly: boolean): void;
  /** Select a file's tab by name. Returns false if there is no such file. */
  selectFile(name: string): boolean;
  /** Flag `line` (1-based) in `file`, select its tab, focus the textarea at that line. */
  markLine(file: string, line: number): boolean;
  clearMarks(): void;
}

const LINE_HEIGHT_EM = 1.5;
let editorCounter = 0;

interface FileView {
  name: string;
  tab: HTMLButtonElement;
  panel: HTMLElement;
  area: HTMLTextAreaElement;
  gutter: HTMLElement;
  highlight: HTMLElement;
  status: HTMLElement;
  markedLine: number | null;
}

export function createEditor(options: EditorOptions = {}): Editor {
  const uid = `ed${++editorCounter}`;
  let readOnly = options.readOnly === true;
  let views: FileView[] = [];
  let selected = 0;

  const root = document.createElement('div');
  root.className = 'editor';

  const tabList = document.createElement('div');
  tabList.className = 'editor-tabs';
  tabList.setAttribute('role', 'tablist');
  tabList.setAttribute('aria-label', 'Lesson files');
  // Phone width: the tab list scrolls horizontally instead of wrapping or overflowing.
  tabList.style.display = 'flex';
  tabList.style.position = 'relative'; // the tabs' offsetLeft is measured from the strip
  tabList.style.overflowX = 'auto';
  tabList.style.flexWrap = 'nowrap';
  tabList.style.maxWidth = '100%';

  const panels = document.createElement('div');
  panels.className = 'editor-panels';
  panels.style.minWidth = '0';

  root.append(tabList, panels);

  function lineHeight(): string {
    return `${LINE_HEIGHT_EM}em`;
  }

  function syncView(v: FileView): void {
    v.gutter.textContent = gutterText(v.area.value);
    v.gutter.scrollTop = v.area.scrollTop;
    positionHighlight(v);
  }

  function positionHighlight(v: FileView): void {
    if (v.markedLine === null) {
      v.highlight.style.display = 'none';
      return;
    }
    const line = clampLine(v.area.value, v.markedLine);
    v.highlight.style.display = 'block';
    v.highlight.style.top = `calc(${(line - 1) * LINE_HEIGHT_EM}em - ${v.area.scrollTop}px + var(--editor-pad, 0.5em))`;
  }

  function buildView(file: LessonFile, index: number): FileView {
    const tabId = `${uid}-tab-${index}`;
    const panelId = `${uid}-panel-${index}`;
    const areaId = `${uid}-area-${index}`;

    const tab = document.createElement('button');
    tab.type = 'button';
    tab.id = tabId;
    tab.className = 'editor-tab';
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', panelId);
    tab.textContent = file.name;
    tab.style.flex = '0 0 auto';
    tab.style.whiteSpace = 'nowrap';

    const panel = document.createElement('div');
    panel.id = panelId;
    panel.className = 'editor-panel';
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tabId);

    const label = document.createElement('label');
    label.htmlFor = areaId;
    label.className = 'editor-label';
    label.textContent = `Code of ${file.name}`;
    // Visually hidden, still announced.
    Object.assign(label.style, {
      position: 'absolute',
      width: '1px',
      height: '1px',
      overflow: 'hidden',
      clip: 'rect(0 0 0 0)',
      whiteSpace: 'nowrap',
    });

    const body = document.createElement('div');
    body.className = 'editor-body';
    Object.assign(body.style, {
      position: 'relative',
      display: 'flex',
      minWidth: '0',
      lineHeight: lineHeight(),
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    });

    const gutter = document.createElement('div');
    gutter.className = 'editor-gutter';
    gutter.setAttribute('aria-hidden', 'true');
    Object.assign(gutter.style, {
      flex: '0 0 auto',
      overflow: 'hidden',
      whiteSpace: 'pre',
      textAlign: 'right',
      // Extra room at the bottom: the code box may carry a horizontal scroll bar, and the last
      // line number must be able to reach the position of the last line (Req 33.3).
      padding: 'var(--editor-pad, 0.5em) 0.5em calc(var(--editor-pad, 0.5em) + 1.5rem)',
      // The height is set to the code box's height (see followHeight), not to the height of all
      // the lines, so the gutter has something to scroll. The width stays that of the numbers.
      alignSelf: 'flex-start',
      boxSizing: 'border-box',
      userSelect: 'none',
      lineHeight: lineHeight(),
    });

    const scroller = document.createElement('div');
    Object.assign(scroller.style, { position: 'relative', flex: '1 1 auto', minWidth: '0' });

    const highlight = document.createElement('div');
    highlight.className = 'editor-line-mark';
    highlight.setAttribute('aria-hidden', 'true');
    Object.assign(highlight.style, {
      display: 'none',
      position: 'absolute',
      left: '0',
      right: '0',
      height: lineHeight(),
      pointerEvents: 'none',
    });

    const area = document.createElement('textarea');
    area.id = areaId;
    area.className = 'editor-area';
    area.value = file.content;
    area.readOnly = readOnly;
    area.spellcheck = false;
    area.wrap = 'off';
    area.setAttribute('autocapitalize', 'off');
    area.setAttribute('autocomplete', 'off');
    Object.assign(area.style, {
      display: 'block',
      boxSizing: 'border-box',
      width: '100%',
      minHeight: '12em',
      // Tall enough for the lesson (up to 28 lines), so the code is not hidden behind a scroll bar.
      height: `calc(${Math.min(28, Math.max(8, file.content.split('\n').length + 1)) * LINE_HEIGHT_EM}em + 2 * var(--editor-pad, 0.5em))`,
      margin: '0',
      padding: 'var(--editor-pad, 0.5em)',
      whiteSpace: 'pre',
      overflow: 'auto',
      resize: 'vertical',
      lineHeight: lineHeight(),
      fontFamily: 'inherit',
      background: 'transparent',
      position: 'relative',
    });

    const status = document.createElement('p');
    status.className = 'editor-mark-status';
    status.setAttribute('role', 'status');

    scroller.append(highlight, area);
    body.append(gutter, scroller);
    panel.append(label, body, status);

    const view: FileView = { name: file.name, tab, panel, area, gutter, highlight, status, markedLine: null };

    // The gutter is exactly as tall as the code box, also after the box is resized or shown (Req 33.3).
    const followHeight = (): void => {
      if (area.offsetHeight > 0) gutter.style.height = `${area.offsetHeight}px`;
      gutter.scrollTop = area.scrollTop;
    };
    if (typeof ResizeObserver === 'function') new ResizeObserver(followHeight).observe(area);
    area.addEventListener('scroll', () => {
      gutter.scrollTop = area.scrollTop;
      positionHighlight(view);
    });
    area.addEventListener('input', () => {
      // Edits invalidate the flagged line.
      view.markedLine = null;
      status.textContent = '';
      syncView(view);
      options.onChange?.();
    });
    tab.addEventListener('click', () => select(index, false));
    tab.addEventListener('keydown', (ev) => {
      const next = nextTabIndex(index, views.length, ev.key);
      if (next === null) return;
      ev.preventDefault();
      select(next, true);
    });

    syncView(view);
    return view;
  }

  function select(index: number, focusTab: boolean): void {
    if (views.length === 0) return;
    selected = Math.min(Math.max(index, 0), views.length - 1);
    views.forEach((v, i) => {
      const on = i === selected;
      v.tab.setAttribute('aria-selected', on ? 'true' : 'false');
      v.tab.tabIndex = on ? 0 : -1;
      v.panel.hidden = !on;
    });
    const active = views[selected];
    if (active) {
      if (focusTab) active.tab.focus();
      // Move only the tab strip. scrollIntoView() on the tab also scrolls the page that holds this frame,
      // which cancelled the host's own scroll to the two-engines view.
      const left = active.tab.offsetLeft;
      const right = left + active.tab.offsetWidth;
      if (left < tabList.scrollLeft) tabList.scrollLeft = left;
      else if (right > tabList.scrollLeft + tabList.clientWidth) tabList.scrollLeft = right - tabList.clientWidth;
      syncView(active);
    }
  }

  function setFiles(files: readonly LessonFile[]): void {
    tabList.replaceChildren();
    panels.replaceChildren();
    views = files.map((f, i) => buildView(f, i));
    for (const v of views) {
      tabList.append(v.tab);
      panels.append(v.panel);
    }
    select(0, false);
  }

  function findIndex(name: string): number {
    return views.findIndex((v) => v.name === name);
  }

  function clearMarks(): void {
    for (const v of views) {
      v.markedLine = null;
      v.status.textContent = '';
      positionHighlight(v);
    }
  }

  return {
    element: root,
    setFiles,
    getFiles(): LessonFile[] {
      return views.map((v) => ({ name: v.name, content: v.area.value }));
    },
    setReadOnly(value: boolean): void {
      readOnly = value;
      for (const v of views) v.area.readOnly = value;
    },
    selectFile(name: string): boolean {
      const i = findIndex(name);
      if (i === -1) return false;
      select(i, false);
      return true;
    },
    markLine(file: string, line: number): boolean {
      const i = findIndex(file);
      const v = views[i];
      if (i === -1 || !v) return false;
      clearMarks();
      select(i, false);
      const text = v.area.value;
      const target = clampLine(text, line);
      v.markedLine = target;
      v.status.textContent = `Line ${target} of ${v.name} is flagged.`;
      const { start, end } = lineRange(text, target);
      // A frame that no one has pressed in (the page started the run) can't take focus: the browser logs a
      // permissions-policy violation. The line is still flagged and selected; focus moves only after a press.
      const pressed = (globalThis.navigator as Navigator | undefined)?.userActivation?.hasBeenActive;
      if (pressed !== false) v.area.focus();
      v.area.setSelectionRange(start, end);
      // Scroll the line into view (fixed line height, so this is arithmetic).
      const em = parseFloat(getComputedStyle(v.area).fontSize) || 16;
      const lh = em * LINE_HEIGHT_EM;
      const top = (target - 1) * lh;
      if (top < v.area.scrollTop || top + lh > v.area.scrollTop + v.area.clientHeight) {
        v.area.scrollTop = Math.max(0, top - v.area.clientHeight / 2);
      }
      syncView(v);
      return true;
    },
    clearMarks,
  };
}
