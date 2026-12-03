import { describe, expect, it } from 'vitest';
import { LIVE_CHECK_NOTE, liveCheckNote } from '../../app/src/ui/paste';
import { checkWording } from './wording-rules';

/** Req 58.10: the note beside the paste box in a build with a proxy address, and without one. */
describe('the note beside the paste box', () => {
  it('is unchanged in a build with no proxy address', () => {
    expect(liveCheckNote(undefined)).toBe(LIVE_CHECK_NOTE);
    expect(LIVE_CHECK_NOTE).toContain('only third-party request this page makes.');
  });
  it('with a proxy address names its origin, what it receives, and the manual step, and keeps the live-check sentence', () => {
    const note = liveCheckNote('https://afterclass-proxy.ops-a0b.workers.dev');
    expect(note).toContain('only third-party request this page makes before you recover a lesson.');
    expect(note).toContain('https://afterclass-proxy.ops-a0b.workers.dev,');
    expect(note).toContain('capture address');
    expect(note).toContain('IP address');
    expect(note).toContain('by hand');
    expect(liveCheckNote('https://p.example/path/')).toContain('https://p.example,');
  });
  it('passes the wording rules in both states', () => {
    expect(checkWording(liveCheckNote(undefined))).toEqual([]);
    expect(checkWording(liveCheckNote('https://p.example/'))).toEqual([]);
  });
});
