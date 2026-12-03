import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createRunnerController,
  STOP_REPORT_DEADLINE_MS,
  STOP_RELOAD_DELAY_MS,
} from '../../app/src/runner/host-controller';
import { makeStatus, type HostCommand, type RunnerState } from '../../app/src/runner/messages';
import { RUNNER_STOP_TIMEOUT_MS } from '../../core/src/limits';

function setup() {
  const posted: HostCommand[] = [];
  const states: RunnerState[] = [];
  let reloads = 0;
  const c = createRunnerController({
    frame: { post: (cmd) => posted.push(cmd), reload: () => void reloads++ },
    onState: (s) => states.push(s),
  });
  const status = (s: RunnerState) => c.handleStatus(makeStatus(s));
  return { c, posted, states, status, reloads: () => reloads };
}

describe('runner host controller', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('sends a tilt only once the frame is ready', () => {
    const t = setup();
    t.c.tilt(90);
    expect(t.posted).toEqual([]);
    t.status('ready');
    t.c.tilt(90);
    expect(t.posted.map((p) => p.type)).toEqual(['tilt']);
  });

  it('queues the lesson until the frame is ready, then sends it', () => {
    const t = setup();
    t.c.load('#abc');
    expect(t.posted).toEqual([]);
    t.status('ready');
    expect(t.posted.map((p) => p.type)).toEqual(['load']);
    expect(t.states).toEqual(['ready']);
  });

  it('timing constants fit inside the stop timeout', () => {
    expect(STOP_RELOAD_DELAY_MS).toBeLessThan(STOP_REPORT_DEADLINE_MS);
    expect(STOP_REPORT_DEADLINE_MS).toBeLessThan(RUNNER_STOP_TIMEOUT_MS);
  });

  it('a busy frame is reloaded and "stopped" is reported in time', () => {
    const t = setup();
    t.c.load('#abc');
    t.status('ready');
    t.status('loaded');
    t.c.run();
    t.status('running');
    expect(t.c.isRunning()).toBe(true);
    t.c.stop();
    expect(t.posted.at(-1)?.type).toBe('stop');
    vi.advanceTimersByTime(STOP_RELOAD_DELAY_MS);
    expect(t.reloads()).toBe(1);
    // The frame never answers; the deadline still reports.
    vi.advanceTimersByTime(STOP_REPORT_DEADLINE_MS - STOP_RELOAD_DELAY_MS);
    expect(t.states.at(-1)).toBe('stopped');
    expect(t.c.isRunning()).toBe(false);
  });

  it('reports stopped on the fresh frame ready, resends the lesson, hides the extra "loaded"', () => {
    const t = setup();
    t.c.load('#abc');
    t.status('ready');
    t.status('running');
    t.c.stop();
    vi.advanceTimersByTime(STOP_RELOAD_DELAY_MS);
    t.status('running'); // stale message from the old document
    t.status('ready');
    expect(t.states.at(-1)).toBe('stopped');
    expect(t.posted.filter((p) => p.type === 'load')).toHaveLength(2);
    t.status('loaded');
    expect(t.states.at(-1)).toBe('stopped');
    vi.advanceTimersByTime(RUNNER_STOP_TIMEOUT_MS);
    expect(t.states.filter((s) => s === 'stopped')).toHaveLength(1);
  });

  it('a cooperative stop avoids the reload', () => {
    const t = setup();
    t.status('ready');
    t.status('running');
    t.c.stop();
    t.status('stopped');
    vi.advanceTimersByTime(RUNNER_STOP_TIMEOUT_MS);
    expect(t.reloads()).toBe(0);
    expect(t.states.filter((s) => s === 'stopped')).toHaveLength(1);
  });

  it('ignores stop when nothing is running', () => {
    const t = setup();
    t.status('ready');
    t.c.stop();
    expect(t.posted.some((p) => p.type === 'stop')).toBe(false);
  });
});
