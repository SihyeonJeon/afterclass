// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  EMULATED_VALUES,
  SUPPORTED_CALLS,
  createSenseHatHost,
  createSenseHatView,
  installSenseHat,
  scanSenseHatCalls,
  type Rgb,
} from '../../app/src/runner/sense-hat';
import { initSkulpt, runProgram } from '../../app/src/runner/skulpt-wrapper';

const vendor = (dir: string, f: string): string =>
  readFileSync(join(process.cwd(), 'app/public/vendor', dir, f), 'utf8');

const ENGINES = [
  { name: 'stock (Skulpt 1.2.0)', dir: 'skulpt' },
  { name: 'fork (skulpt-dist 0.11.1.34)', dir: 'skulpt-dist' },
] as const;

describe.each(ENGINES)('Sense HAT shim registered with the $name engine', ({ dir }) => {
  let out = '';
  const pixelsSeen: Rgb[][] = [];
  const unsupported: string[] = [];
  const host = createSenseHatHost({
    onPixels: (p) => pixelsSeen.push(p.map((c) => [...c] as Rgb)),
    onUnsupported: (n) => unsupported.push(n),
  });
  beforeAll(() => {
    (globalThis as { Sk?: unknown }).Sk = undefined;
    (0, eval)(vendor(dir, 'skulpt.min.js'));
    (0, eval)(vendor(dir, 'skulpt-stdlib.js'));
    expect(installSenseHat((globalThis as unknown as { Sk: Parameters<typeof installSenseHat>[0] }).Sk, host)).toBe(true);
    initSkulpt({
      output: { clear: () => void (out = ''), append: (t) => void (out += t) },
      promptForInput: () => Promise.reject(new Error('no input')),
    });
  });
  const run = (code: string) => runProgram([{ name: 'main.py', content: code }], 'main.py');

  it('returns the same fixed sensor values on repeated calls', async () => {
    const r = await run(
      'from sense_hat import SenseHat\ns = SenseHat()\nfor i in range(2):\n    print(s.get_temperature(), s.get_temperature_from_pressure(), s.get_humidity(), s.get_pressure())\n',
    );
    expect(r.status).toBe('ok');
    const e = EMULATED_VALUES;
    const line = `${e.temperature} ${e.temperatureFromPressure} ${e.humidity} ${e.pressure}`;
    expect(out).toBe(`${line}\n${line}\n`);
  });

  it('set_pixel then get_pixel returns the same triple, clear resets', async () => {
    const r = await run(
      'from sense_hat import SenseHat\ns = SenseHat()\ns.set_pixel(1, 2, 10, 20, 30)\nprint(s.get_pixel(1, 2))\ns.set_pixel(3, 3, (7, 8, 9))\nprint(s.get_pixel(3, 3))\ns.clear()\nprint(s.get_pixel(1, 2))\ns.clear(255, 0, 0)\nprint(s.get_pixels()[63])\n',
    );
    expect(r.status).toBe('ok');
    expect(out).toBe('[10, 20, 30]\n[7, 8, 9]\n[0, 0, 0]\n[255, 0, 0]\n');
  });

  it('set_pixels takes 64 triples; a wrong length is a ValueError', async () => {
    const ok = await run('from sense_hat import SenseHat\ns = SenseHat()\ns.set_pixels([(1, 2, 3)] * 64)\nprint(s.get_pixel(7, 7))\n');
    expect(ok.status === 'error' ? ok.error.message : 'ok').toBe('ok');
    expect(out).toBe('[1, 2, 3]\n');
    const bad = await run('from sense_hat import SenseHat\ns = SenseHat()\ns.set_pixels([(1, 2, 3)] * 3)\n');
    expect(bad.status).toBe('error');
    if (bad.status === 'error') expect(bad.error.type).toBe('ValueError');
  });

  it('an unsupported call raises AttributeError, returns no value and is reported', async () => {
    unsupported.length = 0;
    const r = await run('from sense_hat import SenseHat\ns = SenseHat()\nx = s.get_accelerometer()\nprint("unreachable")\n');
    expect(r.status).toBe('error');
    if (r.status === 'error') {
      expect(r.error.type).toBe('AttributeError');
      expect(r.error.message).toContain('get_accelerometer');
    }
    expect(out).not.toContain('unreachable');
    expect(unsupported).toEqual(['get_accelerometer']);
    expect(host.reached()).toContain('get_accelerometer');
  });

  it('show_message and show_letter are accepted', async () => {
    const r = await run('from sense_hat import SenseHat\ns = SenseHat()\ns.show_message("hi", scroll_speed=0.05)\ns.show_letter("A")\nprint("ok")\n');
    expect(r.status).toBe('ok');
    expect(out).toBe('ok\n');
  });
});

describe('LED matrix view', () => {
  it('has 64 cells whose colours read back from the DOM', () => {
    const mk = () => document.createElement('div');
    const parts = { matrix: mk(), readings: mk(), message: mk(), unsupported: mk() };
    const view = createSenseHatView(parts);
    expect(parts.matrix.querySelectorAll('[data-led]').length).toBe(64);
    const host = createSenseHatHost({ onPixels: (p) => view.update(p), onReading: (n, v) => view.reading(n, v) });
    host.call('set_pixel', [2, 1, 12, 34, 56]);
    const cell = parts.matrix.querySelector('[data-led="10"]') as HTMLElement;
    expect(cell.style.backgroundColor).toBe('rgb(12, 34, 56)');
    host.call('get_humidity', []);
    expect(parts.readings.textContent).toContain('emulated values');
    view.unsupported(['get_gyroscope']);
    expect(parts.unsupported.textContent).toContain('get_gyroscope()');
  });

  it('the shim source never uses innerHTML or outerHTML', () => {
    const src = readFileSync(join(process.cwd(), 'app/src/runner/sense-hat.ts'), 'utf8')
      .split('\n')
      .filter((l) => !l.trim().startsWith('*') && !l.trim().startsWith('//'))
      .join('\n');
    expect(src).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML/);
  });
});

describe('scanSenseHatCalls', () => {
  it('lists unsupported methods on SenseHat variables, once each, in order', () => {
    const code =
      'from sense_hat import SenseHat\nsense = SenseHat()\nsense.clear()\nsense.get_accelerometer()\nx = sense.get_gyroscope()\nsense.get_accelerometer()\nSenseHat().get_compass()\n';
    expect(scanSenseHatCalls(code)).toEqual(['get_accelerometer', 'get_gyroscope', 'get_compass']);
  });
  it('is empty when only supported calls are used and never throws', () => {
    const code =
      'from sense_hat import SenseHat\ns = SenseHat()\n' +
      SUPPORTED_CALLS.filter((c) => c !== 'SenseHat')
        .map((c) => `s.${c}()`)
        .join('\n');
    expect(scanSenseHatCalls(code)).toEqual([]);
    expect(scanSenseHatCalls(undefined as unknown as string)).toEqual([]);
  });
});
