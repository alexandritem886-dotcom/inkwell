import { describe, expect, it } from 'vitest';
import { runLocalAction } from '../src/lib/ai/local';
import type { AiRequest } from '../src/types';

function req(partial: Partial<AiRequest>): AiRequest {
  return {
    action: 'proofread',
    text: '',
    instruction: '',
    context: '',
    form: 'Novel',
    ...partial,
  };
}

describe('offline local AI engine', () => {
  it('proofreads spelling, spacing, repeated words and apostrophes', () => {
    const res = runLocalAction(
      req({
        action: 'proofread',
        text: 'She dont know  what  happend , teh the light was  wierd and and cold .',
      }),
    );
    expect(res.provider).toBe('local');
    expect(res.operation).toBe('replace');
    expect(res.suggestedText).toContain("don't");
    expect(res.suggestedText).toContain('the');
    expect(res.suggestedText).toContain('weird');
    expect(res.suggestedText).not.toMatch(/ {2,}/);
    expect(res.suggestedText).not.toMatch(/ ,/);
    expect(res.suggestedText).not.toMatch(/\band and\b/i);
    expect(res.summary.length).toBeGreaterThan(0);
    expect(res.notes.length).toBeGreaterThan(0);
  });

  it('rewrites and improves prose while preserving meaning and voice', () => {
    const input =
      'She was in order to make sure that she could see the light. It was very very cold, and the wind was blowing strongly across the very dark water.';
    const rewrite = runLocalAction(req({ action: 'rewrite', text: input, style: 'concise' }));
    expect(rewrite.operation).toBe('replace');
    expect(rewrite.suggestedText.trim().length).toBeGreaterThan(0);
    expect(rewrite.suggestedText).not.toBe(input);
    expect(rewrite.suggestedText.toLowerCase()).toContain('light');

    const improve = runLocalAction(req({ action: 'improve', text: input }));
    expect(improve.operation).toBe('replace');
    expect(improve.suggestedText.length).toBeGreaterThan(0);
    expect(improve.notes.length).toBeGreaterThan(0);
  });

  it('shortens wordy passages and expands thin ones', () => {
    const wordy =
      'In spite of the fact that it was very late, she decided that she was going to walk down to the harbour in order to see whether the light was still burning at the end of the old stone pier.';
    const shorter = runLocalAction(req({ action: 'shorten', text: wordy }));
    expect(shorter.operation).toBe('replace');
    expect(shorter.suggestedText.trim().length).toBeGreaterThan(0);
    expect(shorter.suggestedText.length).toBeLessThanOrEqual(wordy.length);

    const thin = 'The lantern was lit.';
    const expanded = runLocalAction(req({ action: 'expand', text: thin }));
    expect(expanded.operation).toBe('replace');
    expect(expanded.suggestedText.length).toBeGreaterThan(thin.length);
    expect(expanded.notes.length).toBeGreaterThan(0);
  });

  it('continues a chapter as an insert-after suggestion, never a replacement', () => {
    const res = runLocalAction(
      req({
        action: 'continue',
        text: 'Mara pushed open the door of the Salt Lantern. Salt hung in the air, and somewhere below the floorboards the tide turned over in its sleep.',
        context: 'Form: Novel\nGenre: Mystery',
      }),
    );
    expect(res.operation).toBe('append-after');
    expect(res.suggestedText.trim().length).toBeGreaterThan(30);
    expect(res.notes.length).toBeGreaterThan(0);
  });

  it('returns advisory notes only for critique, analyse and brainstorm', () => {
    const prose =
      'Mara walked to the window. She was very angry and very afraid, and she felt fear in her heart. "Dont go," Elias said softly. "You never listen to me!" she shouted. The light flickered and died.';

    for (const action of ['critique', 'analyze'] as const) {
      const res = runLocalAction(req({ action, text: prose }));
      expect(res.operation).toBe('note');
      expect(res.notes.length).toBeGreaterThan(0);
      expect(res.suggestedText).toBe('');
      expect(res.summary.length).toBeGreaterThan(0);
    }

    const brainstorm = runLocalAction(
      req({
        action: 'brainstorm',
        text: 'A coastal mystery about a drowned village and a missing brother.',
        instruction: 'twists',
      }),
    );
    expect(brainstorm.operation).toBe('note');
    expect(brainstorm.notes.length).toBeGreaterThanOrEqual(3);
  });

  it('refuses empty input for prose actions but allows brainstorming from a blank prompt', () => {
    expect(() => runLocalAction(req({ action: 'proofread', text: '   ' }))).toThrow(/nothing on the page/i);
    const brainstorm = runLocalAction(req({ action: 'brainstorm', text: '' }));
    expect(brainstorm.operation).toBe('note');
    expect(brainstorm.notes.length).toBeGreaterThan(0);
  });
});
