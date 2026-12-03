import { describe, expect, it } from 'vitest';
import { imageFailureNote } from '../../app/src/runner/archived-images';
import { assetAddress } from '../../app/src/runner/skulpt-wrapper';

const used = [{ name: 'badge.png', url: 'https://assets.example.test/fixture/badge.png' }];
const ioError = { type: 'IOError', message: "[Errno 2] No such file or directory: 'badge.png'" };

describe('assetAddress: what Sk.imageProxy returns (Req 23.1)', () => {
  it('gives the src of a loaded image, a string as it is, and a request-free address otherwise', () => {
    expect(assetAddress({ src: 'https://web.archive.org/web/20200102030405im_/https://assets.example.test/x.png' })).toBe(
      'https://web.archive.org/web/20200102030405im_/https://assets.example.test/x.png',
    );
    expect(assetAddress('data:image/gif;base64,AAAA')).toBe('data:image/gif;base64,AAAA');
    for (const nothing of [undefined, null, {}, { src: 5 }, { src: '' }, 7]) expect(assetAddress(nothing)).toBe('data:,');
  });
});

describe('imageFailureNote (Req 23.2, 23.3)', () => {
  it('with the mode off, says how many images the lesson needs and names the control', () => {
    const note = imageFailureNote(false, used, ioError, []);
    expect(note).toContain('This lesson needs 1 image that Trinket hosted (badge.png)');
    expect(note).toContain('"load archived images from web.archive.org"');
    expect(note).toContain('nothing was requested');
  });

  it('counts several images', () => {
    const two = [...used, { name: 'a/b.png', url: 'https://assets.example.test/b.png' }];
    expect(imageFailureNote(false, two, ioError, [])).toContain('This lesson needs 2 images that Trinket hosted (badge.png, a/b.png)');
  });

  it('with the mode on, names what was requested and what failed', () => {
    const note = imageFailureNote(true, used, ioError, ['badge.png']);
    expect(note).toContain('requested from web.archive.org');
    expect(note).toContain('These didn\'t load from web.archive.org: badge.png.');
    expect(note).not.toContain('nothing was requested');
  });

  it('adds nothing when the lesson uses no asset, or the error is unrelated to images', () => {
    expect(imageFailureNote(false, [], ioError, [])).toBeUndefined();
    expect(imageFailureNote(false, used, { type: 'ZeroDivisionError', message: 'division by zero' }, [])).toBeUndefined();
  });

  it('adds a note when the error names the asset even if the type is unusual', () => {
    expect(imageFailureNote(false, used, { type: 'TypeError', message: "cannot read 'badge.png'" }, [])).toContain('needs 1 image');
  });
});
