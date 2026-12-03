import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  MAX_MESSAGE_FRAGMENT_LENGTH,
  PROTOCOL,
  PROTOCOL_VERSION,
  RUNNER_STATES,
  makeCommand,
  makeStatus,
  parseHostCommand,
  parseRunnerStatus,
} from '../../app/src/runner/messages';

const base = { protocol: PROTOCOL, version: PROTOCOL_VERSION };

describe('parseHostCommand', () => {
  it('accepts run, stop and load', () => {
    expect(parseHostCommand({ ...base, type: 'run' })).toEqual({ ...base, type: 'run' });
    expect(parseHostCommand({ ...base, type: 'stop', extra: 1 })).toEqual({ ...base, type: 'stop' });
    expect(parseHostCommand({ ...base, type: 'load', fragment: 'abc' })).toEqual({ ...base, type: 'load', fragment: 'abc' });
  });

  it('rejects wrong protocol, version, type and shapes', () => {
    expect(parseHostCommand({ ...base, protocol: 'x', type: 'run' })).toBeNull();
    expect(parseHostCommand({ ...base, version: 2, type: 'run' })).toBeNull();
    expect(parseHostCommand({ ...base, type: 'reboot' })).toBeNull();
    expect(parseHostCommand({ ...base, type: 'load' })).toBeNull();
    expect(parseHostCommand({ ...base, type: 'load', fragment: 5 })).toBeNull();
    expect(parseHostCommand({ ...base, type: 'load', fragment: 'a'.repeat(MAX_MESSAGE_FRAGMENT_LENGTH + 1) })).toBeNull();
    for (const v of [null, undefined, 'run', 3, [], [base]]) expect(parseHostCommand(v)).toBeNull();
  });

  it('survives hostile getters', () => {
    const evil = new Proxy({}, { get() { throw new Error('x'); } });
    expect(parseHostCommand(evil)).toBeNull();
    expect(parseRunnerStatus(evil)).toBeNull();
  });

  it('accepts a tilt of whole degrees from 0 to 359 and nothing else', () => {
    expect(parseHostCommand({ ...base, type: 'tilt', yaw: 90 })).toEqual({ ...base, type: 'tilt', yaw: 90 });
    for (const yaw of [-1, 360, 1.5, NaN, '90', null, undefined]) expect(parseHostCommand({ ...base, type: 'tilt', yaw })).toBeNull();
  });

  it('round-trips makeCommand', () => {
    for (const c of [makeCommand('run'), makeCommand('stop'), makeCommand('load', 'zz'), makeCommand('tilt', 200)]) {
      expect(parseHostCommand(c)).toEqual(c);
    }
  });
});

describe('parseRunnerStatus', () => {
  it('accepts every state with and without detail', () => {
    for (const state of RUNNER_STATES) {
      expect(parseRunnerStatus(makeStatus(state))).toEqual(makeStatus(state));
      expect(parseRunnerStatus(makeStatus(state, 'hi'))).toEqual(makeStatus(state, 'hi'));
    }
  });

  it('truncates detail to 500 characters', () => {
    expect(parseRunnerStatus(makeStatus('error', 'a'.repeat(900)))?.detail).toHaveLength(500);
  });

  it('carries an outcome line, cut to 500 characters, and rejects a non-text one', () => {
    expect(parseRunnerStatus(makeStatus('finished', undefined, 'Hello'))?.outcome).toBe('Hello');
    expect(parseRunnerStatus(makeStatus('error', undefined, 'x'.repeat(900)))?.outcome).toHaveLength(500);
    expect(parseRunnerStatus(makeStatus('ready'))).not.toHaveProperty('outcome');
    expect(parseRunnerStatus({ ...base, type: 'status', state: 'error', outcome: 7 })).toBeNull();
  });

  it('rejects bad shapes', () => {
    expect(parseRunnerStatus({ ...base, type: 'status', state: 'exploded' })).toBeNull();
    expect(parseRunnerStatus({ ...base, type: 'status', state: 'ready', detail: 4 })).toBeNull();
    expect(parseRunnerStatus({ ...base, type: 'run', state: 'ready' })).toBeNull();
    expect(parseRunnerStatus({ ...base, version: 0, type: 'status', state: 'ready' })).toBeNull();
    expect(parseRunnerStatus(null)).toBeNull();
    expect(parseRunnerStatus([])).toBeNull();
  });
});

describe('validators never throw on arbitrary input', () => {
  it('property: no throw, and any accepted value has the right protocol', () => {
    fc.assert(
      fc.property(fc.anything(), (v) => {
        const c = parseHostCommand(v);
        const s = parseRunnerStatus(v);
        if (c) expect(c.protocol).toBe(PROTOCOL);
        if (s) expect(RUNNER_STATES).toContain(s.state);
      }),
    );
  });

  it('property: near-valid objects never throw', () => {
    const val = fc.oneof(fc.string(), fc.integer(), fc.constant(null), fc.constant(undefined), fc.boolean(), fc.array(fc.anything()));
    fc.assert(
      fc.property(
        fc.record({ protocol: fc.oneof(fc.constant(PROTOCOL), val), version: fc.oneof(fc.constant(1), val), type: fc.oneof(fc.constantFrom('run', 'stop', 'load', 'status'), val), fragment: val, state: fc.oneof(fc.constantFrom(...RUNNER_STATES), val), detail: val }, { requiredKeys: [] }),
        (v) => {
          parseHostCommand(v);
          parseRunnerStatus(v);
        },
      ),
    );
  });
});
