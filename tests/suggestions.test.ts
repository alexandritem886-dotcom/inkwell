import { describe, expect, it } from 'vitest';
import {
  applySuggestionToHtml,
  findMarkerText,
  hasMarker,
  markerHtml,
  unwrapMarkerInHtml,
  wrapMarker,
} from '../src/lib/suggestions';
import { htmlToPlainText } from '../src/lib/text';
import type { Suggestion } from '../src/types';

function suggestion(partial: Partial<Suggestion>): Suggestion {
  return {
    id: 's1',
    projectId: 'p1',
    chapterId: 'c1',
    chapterTitle: 'Chapter One',
    action: 'rewrite',
    scope: 'chapter',
    originalText: '',
    suggestedText: '',
    baseHtml: '',
    summary: '',
    notes: [],
    operation: 'replace',
    provider: 'local',
    status: 'pending',
    createdAt: 0,
    ...partial,
  };
}

describe('suggestion application', () => {
  it('wraps and unwraps selected passages with a marker', () => {
    expect(markerHtml('TOK', 'word')).toBe('<span data-inkwell-marker="TOK">word</span>');
    const doc = new DOMParser().parseFromString('<p>Hello <strong>brave</strong> world</p>', 'text/html');
    const strong = doc.querySelector('strong')!;
    const wrapped = wrapMarker('TOK', strong, doc);
    expect(wrapped.getAttribute('data-inkwell-marker')).toBe('TOK');
    expect(wrapped.innerHTML).toBe('brave');

    const html = '<p>A <span data-inkwell-marker="TOK">selected</span> phrase.</p>';
    expect(hasMarker(html, 'TOK')).toBe(true);
    expect(hasMarker(html, 'OTHER')).toBe(false);
    expect(findMarkerText(html, 'TOK')).toBe('selected');
    expect(unwrapMarkerInHtml(html)).toBe('<p>A selected phrase.</p>');
  });

  it('replaces only the marked selection and preserves the rest of the chapter', () => {
    const token = 'TOK_SEL';
    const html = `<p>Before <span data-inkwell-marker="${token}">the old grey door</span> after.</p><p>Second paragraph stays.</p>`;
    const s = suggestion({
      scope: 'selection',
      action: 'rewrite',
      operation: 'replace',
      originalText: 'the old grey door',
      suggestedText: 'the weathered iron gate',
      markerToken: token,
      baseHtml: html,
    });
    const res = applySuggestionToHtml(html, s);
    expect(res.ok).toBe(true);
    expect(res.html).toBeDefined();
    expect(res.html!).not.toContain('data-inkwell-marker');
    expect(res.html!).toContain('Before the weathered iron gate after.');
    expect(res.html!).toContain('Second paragraph stays.');
    expect(res.html!).not.toContain('old grey door');
  });

  it('appends continuation after the selected passage rather than overwriting it', () => {
    const token = 'TOK_INS';
    const html = `<p><span data-inkwell-marker="${token}">The lantern guttered.</span></p>`;
    const s = suggestion({
      scope: 'selection',
      action: 'continue',
      operation: 'append-after',
      originalText: 'The lantern guttered.',
      suggestedText: 'Then the dark came in like water.',
      markerToken: token,
      baseHtml: html,
    });
    const res = applySuggestionToHtml(html, s);
    expect(res.ok).toBe(true);
    const plain = htmlToPlainText(res.html!);
    expect(plain).toContain('The lantern guttered.');
    expect(plain).toContain('Then the dark came in like water.');
    expect(plain.indexOf('guttered')).toBeLessThan(plain.indexOf('dark came in'));
    expect(res.html!).not.toContain('data-inkwell-marker');
  });

  it('rejects stale selection markers', () => {
    const s = suggestion({
      scope: 'selection',
      operation: 'replace',
      originalText: 'old',
      suggestedText: 'new',
      markerToken: 'TOK_GONE',
      baseHtml: '<p><span data-inkwell-marker="TOK_GONE">old</span></p>',
    });
    const res = applySuggestionToHtml('<p>changed entirely</p>', s);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/changed/i);
  });

  it('applies whole-chapter rewrites only when the chapter matches the snapshot', () => {
    const base = '<p>The room was very very cold.</p>';
    const s = suggestion({
      scope: 'chapter',
      operation: 'replace',
      originalText: 'The room was very very cold.',
      suggestedText: 'The room was cold.',
      baseHtml: base,
    });
    const ok = applySuggestionToHtml(base, s);
    expect(ok.ok).toBe(true);
    expect(htmlToPlainText(ok.html!)).toBe('The room was cold.');

    const stale = applySuggestionToHtml('<p>The room was cold. New sentence.</p>', s);
    expect(stale.ok).toBe(false);
    expect(stale.error).toMatch(/changed/i);
  });

  it('accepts whole-chapter continuation base HTML only when unchanged', () => {
    const base = '<p>First line.</p><p>Second line.</p>';
    const s = suggestion({
      scope: 'chapter',
      operation: 'append-after',
      originalText: '',
      suggestedText: 'A third line arrives.',
      baseHtml: base,
    });
    const res = applySuggestionToHtml(base, s);
    expect(res.ok).toBe(true);
    const plain = htmlToPlainText(res.html!);
    expect(plain).toContain('First line.');
    expect(plain).toContain('Second line.');
    expect(plain).toContain('A third line arrives.');
    expect(plain.indexOf('Second line.')).toBeLessThan(plain.indexOf('A third line arrives.'));
  });

  it('never applies advisory note suggestions to the manuscript', () => {
    const s = suggestion({ action: 'critique', operation: 'note', baseHtml: '<p>Text.</p>' });
    const res = applySuggestionToHtml('<p>Text.</p>', s);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/advisory/i);
  });
});
