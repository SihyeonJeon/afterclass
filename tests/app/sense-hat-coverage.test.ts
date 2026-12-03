// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { extractLesson, wrapLessonInCapturePage } from '../../core/src/extract';
import { createSenseHatHost, installSenseHat, type ImuState } from '../../app/src/runner/sense-hat';
import { initSkulpt, runProgram } from '../../app/src/runner/skulpt-wrapper';
import { languageRulesFor } from '../../core/src/language-rules';
import {
  SENSE_HAT_FIXTURES,
  SENSE_HAT_TIMESTAMP,
  senseHatCaptureFile,
  senseHatLesson,
  senseHatOriginalUrl,
  type SenseHatFixture,
} from '../fixtures/sensehat';

const vendor = (dir: string, f: string): string => readFileSync(join(process.cwd(), 'app/public/vendor', dir, f), 'utf8');
const capture = (f: SenseHatFixture): string => readFileSync(join(process.cwd(), 'tests/fixtures/captures', senseHatCaptureFile(f)), 'utf8');

const ENGINES = [
  { name: 'stock (Skulpt 1.2.0)', dir: 'skulpt' },
  { name: 'fork (skulpt-dist 0.11.1.34)', dir: 'skulpt-dist' },
] as const;

describe('the Sense HAT fixtures are lessons (Req 54.5)', () => {
  for (const f of SENSE_HAT_FIXTURES) {
    it(`${f.name}: the capture page on disk is current and reads back as written`, () => {
      expect(capture(f)).toBe(wrapLessonInCapturePage(senseHatLesson(f), { timestamp: SENSE_HAT_TIMESTAMP, originalUrl: senseHatOriginalUrl(f) }));
      const r = extractLesson(capture(f));
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.lesson.files).toEqual([{ name: 'main.py', content: f.code }]);
        expect(r.lesson.language).toBe('python');
      }
    });
  }
  it('cover orientation, compass, raw values, rotation, joystick (events and callbacks), colour and an unsupported call', () => {
    expect(SENSE_HAT_FIXTURES.map((f) => f.name)).toEqual([
      'orientation', 'compass', 'motion-raw', 'rotation-flips', 'joystick', 'joystick-callbacks', 'colour-and-light', 'unsupported-call',
    ]);
    expect(new Set(SENSE_HAT_FIXTURES.map((f) => f.id)).size).toBe(SENSE_HAT_FIXTURES.length);
  });
});

describe.each(ENGINES)('Sense HAT lessons on the $name engine', ({ dir }) => {
  let out = '';
  let currentHost = createSenseHatHost();
  const unsupported: string[] = [];
  const callbackErrors: string[] = [];
  const timers: ReturnType<typeof setTimeout>[] = [];

  async function runFixture(f: SenseHatFixture) {
    out = '';
    unsupported.length = 0;
    const imu: ImuState = { ...(f.imu ?? { pitch: 0, roll: 0, yaw: 0 }) };
    currentHost = createSenseHatHost({ imu, onUnsupported: (n) => unsupported.push(n), onCallbackError: (m) => callbackErrors.push(m) });
    installSenseHat((globalThis as unknown as { Sk: Parameters<typeof installSenseHat>[0] }).Sk, currentHost);
    for (const p of f.presses ?? []) timers.push(setTimeout(() => currentHost.press(p.direction), p.afterMs));
    const read = extractLesson(capture(f));
    if (!read.ok) throw new Error('fixture capture did not extract');
    // The same language rules the Runner page applies to a lesson of this type (print is a statement unless the lesson imports it).
    const rules = languageRulesFor('python', f.code).name;
    const result = await runProgram(read.lesson.files, 'main.py', { rules });
    currentHost.close();
    for (const t of timers.splice(0)) clearTimeout(t);
    return result;
  }

  beforeAll(() => {
    (globalThis as { Sk?: unknown }).Sk = undefined;
    (0, eval)(vendor(dir, 'skulpt.min.js'));
    (0, eval)(vendor(dir, 'skulpt-stdlib.js'));
    initSkulpt({
      output: { clear: () => void (out = ''), append: (t) => void (out += t) },
      promptForInput: () => Promise.reject(new Error('no input')),
    });
  });

  for (const f of SENSE_HAT_FIXTURES) {
    it(f.name, async () => {
      const r = await runFixture(f);
      if (f.endsWith === undefined) {
        expect(r.status === 'error' ? `${r.error.type}: ${r.error.message}` : 'ok').toBe('ok');
      } else {
        expect(r.status).toBe('error');
        if (r.status === 'error') {
          expect(r.error.type).toBe(f.endsWith.type);
          expect(r.error.message).toContain(f.endsWith.mentions);
        }
        expect(unsupported).toEqual([f.endsWith.mentions]);
        expect(currentHost.reached()).toEqual([f.endsWith.mentions]);
      }
      if (f.endsWith === undefined) expect(out).toBe(f.expectedOutput);
      else {
        // The run's own error text follows the printed lines, and names the call.
        expect(out.startsWith(f.expectedOutput)).toBe(true);
        expect(out.slice(f.expectedOutput.length)).toContain(`${f.endsWith.type}: `);
        expect(out.slice(f.expectedOutput.length)).toContain(f.endsWith.mentions);
        expect(out).not.toContain('never printed');
      }
      expect(callbackErrors).toEqual([]);
    });
  }

  it('a callback that fails inside is reported, not run a second time', async () => {
    const f: SenseHatFixture = {
      name: 'cb-error', id: '5e45e1ffff', topic: 'x', expectedOutput: '',
      presses: [{ afterMs: 100, direction: 'up' }],
      code: 'from sense_hat import SenseHat\nimport time\ns = SenseHat()\ndef up(event):\n    print("once")\n    raise ValueError("boom")\ns.stick.direction_up = up\ntime.sleep(0.4)\nprint("end")\n',
    };
    out = '';
    currentHost = createSenseHatHost({ onCallbackError: (m) => callbackErrors.push(m) });
    installSenseHat((globalThis as unknown as { Sk: Parameters<typeof installSenseHat>[0] }).Sk, currentHost);
    callbackErrors.length = 0;
    const t = setTimeout(() => currentHost.press('up'), 100);
    await runProgram([{ name: 'main.py', content: f.code }], 'main.py');
    clearTimeout(t);
    currentHost.close();
    expect(out.split('\n').filter((l) => l === 'once').length).toBe(2); // pressed and released: one call each
    expect(out).toContain('end');
    expect(callbackErrors.length).toBe(2);
    expect(callbackErrors[0]).toContain('boom');
  });
});
