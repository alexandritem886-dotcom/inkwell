import { describe, expect, it } from 'vitest';
import {
  countWords,
  excerpt,
  htmlToPlainText,
  sanitizeHtml,
  stripMarkersHtml,
  stripTrailingPunctuation,
  textToHtml,
  textToInlineHtml,
  initials,
  pluralize,
  daysBetween,
  formatDuration,
} from '../src/lib/text';

describe('text utilities', () => {
  it('counts words across whitespace', () => {
    expect(countWords('  The salt   lantern\nburned low. ')).toBe(5);
    expect(countWords('')).toBe(0);
    expect(countWords('one')).toBe(1);
  });

  it('converts plain text to paragraph html and escapes entities', () => {
    expect(textToHtml('A & B\n\n<Second> line')).toBe('<p>A &amp; B</p><p>&lt;Second&gt; line</p>');
    expect(textToInlineHtml('a < b')).toBe('a &lt; b');
  });

  it('extracts readable plain text from html', () => {
    const plain = htmlToPlainText('<p>Hello <strong>there</strong>.</p><p>Second &amp; last.</p><ul><li>One</li><li>Two</li></ul>');
    expect(plain).toContain('Hello there.');
    expect(plain).toContain('Second & last.');
    expect(plain).toContain('One');
    expect(plain).toContain('Two');
    expect(countWords(plain)).toBe(6);
  });

  it('sanitizes dangerous markup but keeps safe formatting', () => {
    const dirty =
      '<p onclick="alert(1)">Hi <strong>bold</strong><script>alert(2)</script></p><img src=x onerror="alert(3)"><a href="javascript:alert(4)">link</a>';
    const clean = sanitizeHtml(dirty);
    expect(clean).not.toContain('script');
    expect(clean).not.toContain('onclick');
    expect(clean).not.toContain('onerror');
    expect(clean).not.toContain('javascript:');
    expect(clean).toContain('<strong>bold</strong>');
    expect(clean).toContain('link');
  });

  it('strips suggestion marker wrappers without losing text', () => {
    const html = '<p>Before <span data-inkwell-marker="TOK_1">selected words</span> after.</p>';
    const stripped = stripMarkersHtml(html);
    expect(stripped).not.toContain('data-inkwell-marker');
    expect(stripped).toContain('Before selected words after.');
    expect(htmlToPlainText(stripped)).toBe('Before selected words after.');
  });

  it('builds excerpts, initials and small formatters', () => {
    expect(excerpt('<p>One two three four five six</p>', 12)).toBe('One two thre…');
    expect(excerpt('<p>Short</p>', 20)).toBe('Short');
    expect(initials('Mara Vane')).toBe('MV');
    expect(initials('  elias  ')).toBe('E');
    expect(stripTrailingPunctuation('Hello...')).toBe('Hello');
    expect(pluralize(1, 'chapter')).toBe('1 chapter');
    expect(pluralize(3, 'chapter')).toBe('3 chapters');
    expect(daysBetween('2026-01-01', '2026-01-11')).toBe(10);
    expect(formatDuration(125)).toBe('2m');
    expect(formatDuration(3725)).toBe('1h 2m');
  });
});
