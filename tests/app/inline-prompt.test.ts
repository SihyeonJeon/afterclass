// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createInlinePrompt } from '../../app/src/runner/skulpt-wrapper';

// The runner frame is sandboxed with allow-scripts only. Without allow-forms the browser
// blocks form submission before the submit event fires, so the prompt must not use a form.
describe('createInlinePrompt', () => {
  it('uses no <form> element', () => {
    const host = document.createElement('div');
    document.body.append(host);
    void createInlinePrompt(host)('Name? ').catch(() => {});
    expect(host.querySelector('form')).toBeNull();
    expect(host.querySelector('input')).not.toBeNull();
    host.remove();
  });

  it('resolves with the typed text on Enter and removes itself', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const p = createInlinePrompt(host)('Name? ');
    const input = host.querySelector('input') as HTMLInputElement;
    input.value = 'graveyard keeper';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await expect(p).resolves.toBe('graveyard keeper');
    expect(host.children.length).toBe(0);
    host.remove();
  });

  it('resolves on the Send button and rejects on Escape', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const p = createInlinePrompt(host)('');
    (host.querySelector('input') as HTMLInputElement).value = 'x';
    (host.querySelector('button') as HTMLButtonElement).click();
    await expect(p).resolves.toBe('x');

    const q = createInlinePrompt(host)('');
    (host.querySelector('input') as HTMLInputElement).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await expect(q).rejects.toThrow('cancelled');
    host.remove();
  });
});
