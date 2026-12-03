import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { describeRecovery, engineReason } from '../../core/src/recovery-facts';
import { FRAGMENT_LENGTH_LIMIT } from '../../core/src/fragment';
import { ENGINE_LABEL } from '../../core/src/fidelity';

const row = (rows: { label: string; text: string }[], label: string): string => rows.find((r) => r.label === label)?.text ?? '';
const base = { captureDate: '2017-05-24 00:17:13 UTC', captureAddress: 'https://web.archive.org/web/20170524001713id_/https://trinket.io/embed/python/5cab63c3da', fragmentLength: 391 };

describe('"How it came back" (Req 60)', () => {
  it('a Sense HAT lesson of type python: two stages, fork by default, the emulator, the link size', () => {
    const f = describeRecovery({ ...base, type: 'python', files: [{ name: 'main.py', content: 'from sense_hat import SenseHat\nsense = SenseHat()\nsense.clear()\n' }] });
    expect(row(f.capture, 'Capture date')).toBe('2017-05-24 00:17:13 UTC');
    expect(row(f.capture, 'Capture address')).toBe(base.captureAddress);
    expect(row(f.capture, 'Files read')).toBe('1 file: main.py (64 characters)');
    expect(row(f.rerun, 'Python engine')).toContain(ENGINE_LABEL.fork);
    expect(row(f.rerun, 'Python engine')).toContain('defaults to Trinket');
    expect(row(f.rerun, 'Language rules')).toBe("Trinket's default rules for the python type.");
    expect(row(f.rerun, 'Ran on')).toBe("The Runner's Sense HAT emulator (emulated values, not measurements) and text output.");
    expect(row(f.rerun, 'Replacement')).toBe(`391 of ${FRAGMENT_LENGTH_LIMIT.toLocaleString('en-US')} characters allowed in a link. The lesson travels inside the link.`);
  });

  it('a turtle lesson that needs the fork names the table entry that decided it', () => {
    const code = 'import turtle\nt = turtle.Turtle()\nt.color(255, 0, 0)\n';
    const f = describeRecovery({ ...base, type: 'python', files: [{ name: 'main.py', content: code }] });
    expect(row(f.rerun, 'Python engine')).toContain(ENGINE_LABEL.fork);
    expect(row(f.rerun, 'Python engine')).toContain('The engine table says so: turtle-color-form: stock failed');
    expect(row(f.rerun, 'Ran on')).toBe('A turtle canvas and text output.');
  });

  it('an f-string lesson goes to the stock engine, and the reason says why', () => {
    const f = describeRecovery({ ...base, type: 'python', files: [{ name: 'main.py', content: 'name = "x"\nprint(f"hi {name}")\n' }] });
    expect(row(f.rerun, 'Python engine')).toContain(ENGINE_LABEL.stock);
    expect(row(f.rerun, 'Python engine')).toContain('fstring-print');
  });

  it('a python3 lesson stays on the stock engine and says nothing was measured on the fork', () => {
    const f = describeRecovery({ ...base, type: 'python3', files: [{ name: 'main.py', content: 'print(1)\n' }] });
    expect(row(f.rerun, 'Python engine')).toContain(ENGINE_LABEL.stock);
    expect(row(f.rerun, 'Python engine')).toContain('no fixture of it was measured on the fork');
    expect(row(f.rerun, 'Language rules')).toMatch(/^Python 3 flags/);
  });

  it('a first line for Python 2 changes the rules and the card says why', () => {
    const f = describeRecovery({ ...base, type: 'python', files: [{ name: 'main.py', content: '# python 2\nprint "x"\n' }] });
    expect(row(f.rerun, 'Language rules')).toMatch(/^Python 2 rules, because the first line asks for Python 2/);
  });

  it('a lesson over the link limit says so, and one that cannot run has no replacement', () => {
    const over = describeRecovery({ ...base, type: 'python', fragmentLength: FRAGMENT_LENGTH_LIMIT + 1, files: [{ name: 'main.py', content: 'print(1)\n' }] });
    expect(row(over.rerun, 'Replacement')).toContain('over the 8,000 allowed in a link');
    const files = describeRecovery({ ...base, type: 'glowscript', files: [{ name: 'main.js', content: 'x' }] });
    expect(row(files.rerun, 'Ran on')).toMatch(/^Not run here/);
    expect(row(files.rerun, 'Replacement')).toMatch(/^None/);
    expect(files.rerun.some((r) => r.label === 'Python engine')).toBe(false);
  });

  it('the demonstration card has no capture date or address', () => {
    const f = describeRecovery({ ...base, type: 'python', demo: true, files: [{ name: 'main.py', content: 'print(1)\n' }] });
    expect(row(f.capture, 'Capture date')).toMatch(/^None\./);
    expect(f.capture.some((r) => r.label === 'Capture address')).toBe(false);
  });

  it('never throws and always gives both stages, for any files and type', () => {
    // Feature: embed-resurrection, Property 33: the recovery card is built for any lesson shape
    fc.assert(
      fc.property(fc.string(), fc.array(fc.record({ name: fc.string(), content: fc.string() }), { maxLength: 4 }), fc.option(fc.nat(20000), { nil: undefined }), (type, files, fragmentLength) => {
        const f = describeRecovery({ type, files, captureDate: 'x', fragmentLength });
        return f.capture.length >= 2 && f.rerun.length >= 1 && [...f.capture, ...f.rerun].every((r) => r.label !== '' && r.text !== '');
      }),
      { numRuns: 100 },
    );
  });

  it('never throws on odd input', () => {
    expect(() => describeRecovery({ ...base, type: '', files: [] })).not.toThrow();
    expect(engineReason('python', [], 'fork')).toContain('defaults');
  });
});
