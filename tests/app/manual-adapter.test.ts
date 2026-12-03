import { describe, expect, it, vi } from 'vitest';
import {
  ManualAdapter,
  checkFileSize,
  choosePastedText,
  chooseDroppedFile,
  manualInstructions,
  readDroppedFiles,
} from '../../app/src/adapters/manual';
import { MANUAL_DROP_MAX_BYTES } from '../../core/src/limits';
import type { IndexEntry } from '../../core/src/types';

const entry: IndexEntry = {
  trinketId: '007ce36640',
  type: 'python',
  newestCaptureTimestamp: '20240101000000',
  originalUrl: 'https://trinket.io/embed/python/007ce36640',
  httpStatus: 200,
};

function fakeFile(size: number, text: () => Promise<string>): File {
  const arrayBuffer = async (): Promise<ArrayBuffer> => {
    const bytes = new TextEncoder().encode(await text());
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  };
  return { size, text, arrayBuffer } as unknown as File;
}

describe('manual input validation', () => {
  it('rejects oversize files and reports the limit', () => {
    const r = checkFileSize(MANUAL_DROP_MAX_BYTES + 1);
    expect(r?.ok).toBe(false);
    if (r && !r.ok && r.error.kind === 'too-large') {
      expect(r.error.limitBytes).toBe(MANUAL_DROP_MAX_BYTES);
      expect(r.error.sizeBytes).toBe(MANUAL_DROP_MAX_BYTES + 1);
      expect(r.error.message).toContain('5 MB');
    } else throw new Error('expected too-large');
  });

  it('accepts a file exactly at the limit', () => {
    expect(checkFileSize(MANUAL_DROP_MAX_BYTES)).toBeNull();
  });

  it('refuses empty and whitespace-only text', () => {
    for (const t of ['', '  \n\t']) {
      const r = choosePastedText(t);
      expect(r.ok === false && r.error.kind).toBe('empty');
    }
    expect(choosePastedText(' x ')).toEqual({ ok: true, text: ' x ' });
  });

  it('uses the first dropped file and notes the rest', () => {
    expect(chooseDroppedFile([])).toBeNull();
    const a = { size: 1 }, b = { size: 2 }, c = { size: 3 };
    expect(chooseDroppedFile([a])).toEqual({ file: a });
    const many = chooseDroppedFile([a, b, c]);
    expect(many?.file).toBe(a);
    expect(many?.note).toContain('3 files');
    expect(many?.note).toContain('other 2');
  });
});

describe('readDroppedFiles', () => {
  it('reads text from the first file and carries the note', async () => {
    const text = vi.fn(async () => 'first');
    const second = vi.fn(async () => 'second');
    const r = await readDroppedFiles([fakeFile(5, text), fakeFile(5, second)]);
    expect(r.ok && r.text).toBe('first');
    expect(r.ok && r.note).toContain('2 files');
    expect(second).not.toHaveBeenCalled();
  });

  it('checks size before reading', async () => {
    const text = vi.fn(async () => 'x');
    const r = await readDroppedFiles([fakeFile(MANUAL_DROP_MAX_BYTES + 1, text)]);
    expect(r.ok === false && r.error.kind).toBe('too-large');
    expect(text).not.toHaveBeenCalled();
  });

  it('reports no files, empty files and read failures', async () => {
    const none = await readDroppedFiles([]);
    expect(none.ok === false && none.error.kind).toBe('empty');
    expect(none.ok === false && none.error.message).toBe('No file was chosen.');
    const empty = await readDroppedFiles([fakeFile(0, async () => '')]);
    expect(empty.ok === false && empty.error.kind).toBe('empty');
    const bad = await readDroppedFiles([fakeFile(1, async () => { throw new Error('denied'); })]);
    expect(bad.ok === false && bad.error.kind).toBe('read-failed');
    expect(bad.ok === false && bad.error.message).toContain('denied');
  });
});

describe('manualInstructions', () => {
  it('links to the raw capture and mentions the limit', () => {
    const m = manualInstructions(entry);
    expect(m.url).toBe(`https://web.archive.org/web/20240101000000id_/${entry.originalUrl}`);
    expect(m.instructions).toContain('5 MB');
  });
});

describe('ManualAdapter flow', () => {
  it('never calls fetch and resolves on submit', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    try {
      const a = new ManualAdapter();
      expect(a.kind).toBe('manual');
      const p = a.fetchCapture(entry);
      expect(a.submit('<html>')).toBe(true);
      expect(await p).toEqual({ ok: true, text: '<html>' });
      expect(f).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('submit without a waiting request returns false; a second submit too', async () => {
    const a = new ManualAdapter();
    expect(a.submit('x')).toBe(false);
    const p = a.fetchCapture(entry);
    a.submit('x');
    await p;
    expect(a.submit('y')).toBe(false);
  });

  it('cancel resolves with not-found; cancel when idle is harmless', async () => {
    const a = new ManualAdapter();
    a.cancel();
    const p = a.fetchCapture(entry);
    a.cancel();
    const r = await p;
    expect(r.ok === false && r.error.kind).toBe('not-found');
    expect(a.submit('late')).toBe(false);
  });

  it('a newer request replaces the older one', async () => {
    const a = new ManualAdapter();
    const first = a.fetchCapture(entry);
    const second = a.fetchCapture(entry);
    const r1 = await first;
    expect(r1.ok === false && r1.error.kind).toBe('not-found');
    a.submit('t');
    expect(await second).toEqual({ ok: true, text: 't' });
  });
});
