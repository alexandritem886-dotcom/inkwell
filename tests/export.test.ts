import { describe, expect, it } from 'vitest';
import { buildMarkdown, buildTxt, chapterWordTotal, exportProjectFile, htmlToBlocks } from '../src/lib/export';
import { validateBackup } from '../src/db/repository';
import { diffWords } from '../src/lib/diff';
import { PROJECT_STORES } from '../src/db/db';
import { createSampleWorkspace } from '../src/db/seed';
import type { Chapter } from '../src/types';

function chapter(id: string, order: number, title: string, content: string): Chapter {
  return {
    id,
    projectId: 'p1',
    folderId: null,
    title,
    kind: 'chapter',
    content,
    order,
    status: 'drafting',
    summary: '',
    outline: '',
    notes: '',
    targetWords: 1000,
    createdAt: 0,
    updatedAt: 0,
  };
}

const chapters: Chapter[] = [
  chapter('c2', 2, 'The Causeway', '<h2>The tide</h2><p>Salt on her <em>lips</em>, Mara ran.</p><ul><li>One lamp</li><li>Two shadows</li></ul>'),
  chapter('c1', 1, 'Low Water', '<p>First <strong>light</strong> broke over the drowned church.</p><blockquote>Nothing stays buried.</blockquote>'),
  chapter('c3', 3, 'Empty', ''),
];

describe('export builders', () => {
  const { project } = createSampleWorkspace(1700000000000);

  it('parses html into typed blocks', () => {
    const blocks = htmlToBlocks('<h2>Heading</h2><p>Para one</p><blockquote>Quote</blockquote><ul><li>A</li><li>B</li></ul>');
    expect(blocks.map((b) => b.kind)).toEqual(['h2', 'p', 'quote', 'bullet', 'bullet']);
    expect(chapterWordTotal(chapters)).toBe(22);
  });

  it('builds TXT in chapter order with readable formatting', () => {
    const txt = buildTxt(project, chapters);
    expect(txt).toContain(project.title.toUpperCase());
    expect(txt.indexOf('LOW WATER')).toBeLessThan(txt.indexOf('THE CAUSEWAY'));
    expect(txt).toContain('First light broke');
    expect(txt).toContain('Salt on her lips');
    expect(txt).toContain('One lamp');
    expect(txt).not.toContain('<strong>');
    expect(txt).toContain('Nothing stays buried.');
  });

  it('builds Markdown with headings, emphasis, quotes and lists', () => {
    const md = buildMarkdown(project, chapters);
    expect(md).toContain(`# ${project.title}`);
    expect(md).toContain('## Low Water');
    expect(md).toContain('**light**');
    expect(md).toContain('*lips*');
    expect(md).toContain('### The tide');
    expect(md).toContain('> Nothing stays buried.');
    expect(md).toContain('- One lamp');
    expect(md.indexOf('## Low Water')).toBeLessThan(md.indexOf('## The Causeway'));
    expect(md).not.toContain('## Empty');
  });

  it('exportProjectFile returns a scoped chapter download for txt', async () => {
    const out = await exportProjectFile(project, chapters, 'txt', 'c2');
    expect(out.filename.endsWith('.txt')).toBe(true);
    expect(out.chapters).toHaveLength(1);
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(out.blob);
    });
    expect(text).toContain('THE CAUSEWAY');
    expect(text).not.toContain('LOW WATER');
  });

  it('builds DOCX and PDF blobs where supported', async () => {
    const docx = await exportProjectFile(project, [chapters[0]], 'docx');
    expect(docx.filename.endsWith('.docx')).toBe(true);
    expect(docx.blob.size).toBeGreaterThan(500);

    const pdf = await exportProjectFile(project, [chapters[0]], 'pdf');
    expect(pdf.filename.endsWith('.pdf')).toBe(true);
    expect(pdf.blob.type).toBe('application/pdf');
    expect(pdf.blob.size).toBeGreaterThan(500);
  }, 20000);
});

describe('backup validation', () => {
  it('accepts an INKWELL backup shaped object', () => {
    const { project } = createSampleWorkspace();
    const data = Object.fromEntries(PROJECT_STORES.map((s) => [s, []])) as Record<string, { id: string }[]>;
    const backup = {
      app: 'inkwell-backup',
      version: 1,
      exportedAt: Date.now(),
      settings: {},
      projects: [project],
      data,
    };
    expect(validateBackup(backup)).toBe(true);
  });

  it('rejects malformed or foreign JSON', () => {
    expect(validateBackup(null)).toBe(false);
    expect(validateBackup({})).toBe(false);
    expect(validateBackup({ app: 'other', version: 1, projects: [], data: {} })).toBe(false);
    expect(validateBackup({ app: 'inkwell-backup', version: 2, projects: [], data: {} })).toBe(false);
    expect(validateBackup({ app: 'inkwell-backup', version: 1, projects: [], data: {} })).toBe(false);
    expect(validateBackup({ app: 'inkwell-backup', version: 1, projects: [{ id: 1 }], data: {} })).toBe(false);
  });
});

describe('word diff', () => {
  it('marks inserted and removed words while keeping shared text', () => {
    const parts = diffWords('the quick brown fox', 'the very quick red fox');
    expect(parts.filter((p) => p.op === 'add').map((p) => p.text.trim()).join(' ')).toContain('very');
    expect(parts.filter((p) => p.op === 'add').map((p) => p.text).join(' ')).toContain('red');
    expect(parts.filter((p) => p.op === 'del').map((p) => p.text.trim()).join(' ')).toContain('brown');
    expect(parts.filter((p) => p.op === 'same').map((p) => p.text).join('')).toContain('quick');
  });

  it('handles empty sides', () => {
    expect(diffWords('', 'new text')).toEqual([{ op: 'add', text: 'new text' }]);
    expect(diffWords('old text', '')).toEqual([{ op: 'del', text: 'old text' }]);
    expect(diffWords('', '')).toEqual([]);
  });
});
