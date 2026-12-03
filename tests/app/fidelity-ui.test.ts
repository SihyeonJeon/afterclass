// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fidelityElements, readOnlyFiles } from '../../app/src/ui/lesson';
import { classifyFidelity, classifyLessonFidelity } from '../../core/src/fidelity';

const BANNED = /recovered|revived|restored/i;
const text = (els: HTMLElement[]): string => els.map((e) => e.textContent ?? '').join('\n');

describe('fidelity display (Req 21.6, 21.7)', () => {
  it('cannot run here: class, named cause, read-only files, no Run control, no banned words', () => {
    const lesson = { files: [{ name: 'main.py', content: 'import numpy as np\nprint(np.zeros(3))\n' }], language: 'python' };
    const v = classifyLessonFidelity(lesson);
    expect(v.fidelityClass).toBe('cannot run here');
    const els = fidelityElements(document, v, 'Type note.');
    const t = text(els);
    expect(t).toContain('Fidelity class: cannot run here');
    expect(t).toContain('numpy');
    expect(t).not.toMatch(BANNED);
    const box = readOnlyFiles(document, lesson);
    expect(box.querySelector('pre')?.textContent).toBe(lesson.files[0]!.content);
    expect(box.querySelector('button, textarea, input')).toBeNull();
    expect(box.textContent).not.toMatch(BANNED);
  });

  it('runs with notes: lists each note and states that fixture results describe the fixtures only', () => {
    const v = classifyLessonFidelity({
      files: [{ name: 'main.py', content: 'from sense_hat import SenseHat\nSenseHat().clear()\n' }],
      language: 'python3',
      assetNames: ['a.png'],
      assetReferences: [{ name: 'a.png', url: 'https://assets.invalid/a.png' }],
    });
    expect(v.fidelityClass).toBe('runs with notes');
    const els = fidelityElements(document, v, 'Type note.');
    const t = text(els);
    expect(t).toContain('Fidelity class: runs with notes');
    expect(els.find((e) => e.tagName === 'UL')?.querySelectorAll('li').length).toBe(v.notes.length);
    expect(v.notes.length).toBe(3);
    expect(t).toMatch(/not this one/);
  });

  it('runs: names the engine and carries the caveat', () => {
    const v = classifyLessonFidelity({ files: [{ name: 'main.py', content: 'print(1)\n' }], language: 'python' });
    const t = text(fidelityElements(document, v, 'Type note.'));
    expect(t).toContain('Fidelity class: runs here.');
    expect(t).toContain("Trinket's Skulpt fork 0.11.1.34");
    expect(t).toMatch(/A label predicts/);
  });

  it('a python3 lesson shows the python3 sentence once (Req 34.4)', () => {
    const v = classifyLessonFidelity({ files: [{ name: 'main.py', content: 'print(1)\n' }], language: 'python3' });
    expect(v.fidelityClass).toBe('runs with notes');
    const type = classifyFidelity('python3');
    const t = text(fidelityElements(document, v, type.text));
    expect(t.split(type.text).length - 1).toBe(1);
    expect(t).toMatch(/A label predicts/);
  });
});
