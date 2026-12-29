import type { Chapter, Project } from '../types';
import { countWords, htmlToPlainText, stripMarkersHtml } from './text';

export type ExportFormat = 'txt' | 'md' | 'docx' | 'pdf';

interface InlineRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
}

interface Block {
  kind: 'p' | 'h2' | 'h3' | 'quote' | 'bullet' | 'number';
  runs: InlineRun[];
  text: string;
  number?: number;
}

function collectRuns(node: Node, style: Omit<InlineRun, 'text'> = {}, out: InlineRun[] = []): InlineRun[] {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.nodeValue ?? '';
    if (text) out.push({ ...style, text });
    return out;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return out;
  const el = node as HTMLElement;
  const tag = el.tagName.toUpperCase();
  if (tag === 'BR') {
    out.push({ ...style, text: '\n' });
    return out;
  }
  const next: Omit<InlineRun, 'text'> = { ...style };
  if (tag === 'B' || tag === 'STRONG') next.bold = true;
  if (tag === 'I' || tag === 'EM') next.italic = true;
  if (tag === 'U') next.underline = true;
  if (tag === 'S' || tag === 'STRIKE') next.strike = true;
  if (tag === 'SCRIPT' || tag === 'STYLE') return out;
  el.childNodes.forEach((child) => collectRuns(child, next, out));
  return out;
}

function normalizeRuns(runs: InlineRun[]): InlineRun[] {
  const merged: InlineRun[] = [];
  for (const run of runs) {
    const prev = merged[merged.length - 1];
    if (prev && prev.bold === run.bold && prev.italic === run.italic && prev.underline === run.underline && prev.strike === run.strike) {
      prev.text += run.text;
    } else {
      merged.push({ ...run });
    }
  }
  return merged;
}

function makeBlock(kind: Block['kind'], runs: InlineRun[], number?: number): Block | null {
  const normalized = normalizeRuns(runs);
  const text = normalized.map((r) => r.text).join('').replace(/[ \t]+\n/g, '\n').trim();
  if (!text) return null;
  return { kind, runs: normalized, text, number };
}

export function htmlToBlocks(html: string): Block[] {
  const clean = stripMarkersHtml(html || '');
  if (!clean.trim()) return [];
  const doc = new DOMParser().parseFromString(`<body>${clean}</body>`, 'text/html');
  const blocks: Block[] = [];
  let looseRuns: InlineRun[] = [];
  const flushLoose = () => {
    if (!looseRuns.length) return;
    const b = makeBlock('p', looseRuns);
    if (b) blocks.push(b);
    looseRuns = [];
  };

  Array.from(doc.body.childNodes).forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = node.nodeValue ?? '';
      if (t.trim()) looseRuns.push({ text: t });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();
    if (tag === 'P' || tag === 'DIV') {
      flushLoose();
      const isSingleLine = el.querySelectorAll('p,div,ul,ol,blockquote,h2,h3').length === 0;
      if (!isSingleLine) {
        // nested structures: recurse shallowly
        Array.from(el.childNodes).forEach((child) => {
          if (child.nodeType === Node.ELEMENT_NODE && ['P', 'DIV', 'H2', 'H3', 'BLOCKQUOTE', 'UL', 'OL'].includes((child as HTMLElement).tagName)) {
            const fake = doc.createElement('div');
            fake.appendChild(child.cloneNode(true));
            blocks.push(...htmlToBlocks(fake.innerHTML));
          } else {
            looseRuns.push(...collectRuns(child));
          }
        });
        const loose = makeBlock('p', looseRuns);
        if (loose) blocks.push(loose);
        looseRuns = [];
      } else {
        const b = makeBlock('p', collectRuns(el));
        if (b) blocks.push(b);
      }
    } else if (tag === 'H1' || tag === 'H2') {
      flushLoose();
      const b = makeBlock('h2', collectRuns(el));
      if (b) blocks.push(b);
    } else if (tag === 'H3' || tag === 'H4') {
      flushLoose();
      const b = makeBlock('h3', collectRuns(el));
      if (b) blocks.push(b);
    } else if (tag === 'BLOCKQUOTE') {
      flushLoose();
      const inner = htmlToBlocks(el.innerHTML);
      if (inner.length) {
        for (const b of inner) blocks.push({ ...b, kind: 'quote' });
      } else {
        const b = makeBlock('quote', collectRuns(el));
        if (b) blocks.push(b);
      }
    } else if (tag === 'UL' || tag === 'OL') {
      flushLoose();
      let n = 1;
      Array.from(el.children).forEach((li) => {
        if (li.tagName.toUpperCase() !== 'LI') return;
        const b = makeBlock(tag === 'OL' ? 'number' : 'bullet', collectRuns(li), tag === 'OL' ? n : undefined);
        if (b) {
          blocks.push(b);
          n += 1;
        }
      });
    } else {
      looseRuns.push(...collectRuns(el));
    }
  });
  flushLoose();
  return blocks;
}

function runsToInlineMarkdown(runs: InlineRun[]): string {
  return runs
    .map((run) => {
      let t = run.text;
      if (!t) return '';
      if (run.strike) t = `~~${t}~~`;
      if (run.italic) t = `*${t}*`;
      if (run.bold) t = `**${t}**`;
      return t;
    })
    .join('')
    .replace(/\n/g, '  \n');
}

function blocksToMarkdown(blocks: Block[]): string {
  return blocks
    .map((b) => {
      const inline = runsToInlineMarkdown(b.runs).trim();
      if (b.kind === 'h2') return `### ${b.text}`;
      if (b.kind === 'h3') return `#### ${b.text}`;
      if (b.kind === 'quote') return `> ${inline.replace(/\n/g, '\n> ')}`;
      if (b.kind === 'bullet') return `- ${inline}`;
      if (b.kind === 'number') return `${b.number ?? 1}. ${inline}`;
      return inline;
    })
    .join('\n\n');
}

function blocksToText(blocks: Block[]): string {
  return blocks
    .map((b) => {
      if (b.kind === 'quote') return b.text.split('\n').map((l) => `  ${l}`).join('\n');
      if (b.kind === 'bullet') return `• ${b.text}`;
      if (b.kind === 'number') return `${b.number ?? 1}. ${b.text}`;
      return b.text;
    })
    .join('\n\n');
}

function orderedChapters(chapters: Chapter[]): Chapter[] {
  return [...chapters].sort((a, b) => a.order - b.order);
}

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'manuscript'
  );
}

export function buildTxt(project: Project, chapters: Chapter[]): string {
  const parts: string[] = [];
  parts.push(project.title.toUpperCase());
  if (project.author) parts.push(`by ${project.author}`);
  parts.push(`${project.type}${project.genre ? ` · ${project.genre}` : ''}`);
  if (project.synopsis.trim()) parts.push(project.synopsis.trim());
  parts.push('\n' + '='.repeat(48) + '\n');
  for (const ch of orderedChapters(chapters)) {
    const blocks = htmlToBlocks(ch.content);
    if (!blocks.length) continue;
    parts.push(ch.title.toUpperCase());
    parts.push('');
    parts.push(blocksToText(blocks));
    parts.push('\n' + '· · ·\n');
  }
  return parts.join('\n').replace(/\n{4,}/g, '\n\n\n').trim() + '\n';
}

export function buildMarkdown(project: Project, chapters: Chapter[]): string {
  const parts: string[] = [];
  parts.push(`# ${project.title}`);
  if (project.author) parts.push(`*by ${project.author}*`);
  parts.push(`**${project.type}**${project.genre ? ` · ${project.genre}` : ''}`);
  if (project.synopsis.trim()) parts.push(`> ${project.synopsis.trim().replace(/\n+/g, '\n> ')}`);
  parts.push('---');
  for (const ch of orderedChapters(chapters)) {
    const blocks = htmlToBlocks(ch.content);
    if (!blocks.length) continue;
    parts.push(`## ${ch.title}`);
    parts.push(blocksToMarkdown(blocks));
    parts.push('---');
  }
  return parts.join('\n\n').replace(/\n{4,}/g, '\n\n\n').trim() + '\n';
}

export async function buildDocx(project: Project, chapters: Chapter[]): Promise<Blob> {
  const docx = await import('docx');
  const {
    Document,
    Packer,
    Paragraph,
    TextRun,
    HeadingLevel,
    AlignmentType,
    PageBreak,
    UnderlineType,
  } = docx;

  const children: InstanceType<typeof Paragraph>[] = [];
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 2400, after: 240 },
      children: [new TextRun({ text: project.title, bold: true, size: 56, font: 'Georgia' })],
    }),
  );
  if (project.author) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 160 },
        children: [new TextRun({ text: `by ${project.author}`, size: 26, italics: true, font: 'Georgia' })],
      }),
    );
  }
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 240 },
      children: [new TextRun({ text: `${project.type}${project.genre ? ` · ${project.genre}` : ''}`, size: 22, color: '666666' })],
    }),
  );
  if (project.synopsis.trim()) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 240, after: 120 },
        children: [new TextRun({ text: project.synopsis.trim(), italics: true, size: 22, color: '444444' })],
      }),
    );
  }
  children.push(new Paragraph({ children: [new PageBreak()] }));

  const makeRun = (run: InlineRun) =>
    new TextRun({
      text: run.text,
      bold: run.bold,
      italics: run.italic,
      strike: run.strike,
      underline: run.underline ? { type: UnderlineType.SINGLE } : undefined,
    });

  orderedChapters(chapters).forEach((ch, idx) => {
    const blocks = htmlToBlocks(ch.content);
    if (!blocks.length) return;
    if (idx > 0) children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        spacing: { after: 300 },
        children: [new TextRun({ text: ch.title, bold: true, size: 36 })],
      }),
    );
    for (const block of blocks) {
      if (block.kind === 'h2' || block.kind === 'h3') {
        children.push(
          new Paragraph({
            heading: block.kind === 'h2' ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3,
            spacing: { before: 240, after: 120 },
            children: block.runs.map(makeRun),
          }),
        );
      } else {
        children.push(
          new Paragraph({
            spacing: { after: 180, line: 320 },
            indent: block.kind === 'quote' ? { left: 480 } : undefined,
            bullet: block.kind === 'bullet' ? { level: 0 } : undefined,
            children:
              block.kind === 'number'
                ? [new TextRun({ text: `${block.number ?? 1}. ` }), ...block.runs.map(makeRun)]
                : block.runs.map(makeRun),
          }),
        );
      }
    }
  });

  const doc = new Document({
    creator: project.author || 'INKWELL',
    title: project.title,
    description: project.synopsis,
    sections: [
      {
        properties: {},
        children,
      },
    ],
  });
  return await Packer.toBlob(doc);
}

function pdfSafe(text: string): string {
  return text
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[—–]/g, '-')
    .replace(/…/g, '...')
    .replace(/•/g, '-')
    .replace(/\u00a0/g, ' ')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');
}

export async function buildPdf(project: Project, chapters: Chapter[]): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 68;
  const marginTop = 78;
  const marginBottom = 72;
  const contentWidth = pageWidth - marginX * 2;
  let y = marginTop;
  let pageStarted = false;

  const newPage = () => {
    doc.addPage();
    y = marginTop;
  };
  const ensure = (needed: number) => {
    if (y + needed > pageHeight - marginBottom) newPage();
  };

  // Title page
  doc.setTextColor(25, 30, 26);
  doc.setFont('times', 'bold');
  doc.setFontSize(30);
  const titleLines = doc.splitTextToSize(pdfSafe(project.title), contentWidth) as string[];
  y = 250;
  titleLines.forEach((line) => {
    doc.text(line, pageWidth / 2, y, { align: 'center' });
    y += 36;
  });
  y += 12;
  if (project.author) {
    doc.setFont('times', 'italic');
    doc.setFontSize(14);
    doc.setTextColor(80, 84, 78);
    doc.text(pdfSafe(`by ${project.author}`), pageWidth / 2, y, { align: 'center' });
    y += 28;
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(120, 122, 116);
  doc.text(pdfSafe(`${project.type}${project.genre ? ` · ${project.genre}` : ''}`), pageWidth / 2, y, { align: 'center' });

  orderedChapters(chapters).forEach((ch) => {
    const blocks = htmlToBlocks(ch.content);
    if (!blocks.length) return;
    newPage();
    pageStarted = true;
    doc.setTextColor(25, 30, 26);
    doc.setFont('times', 'bold');
    doc.setFontSize(20);
    const chapterTitle = doc.splitTextToSize(pdfSafe(ch.title), contentWidth) as string[];
    chapterTitle.forEach((line) => {
      ensure(28);
      doc.text(line, marginX, y);
      y += 25;
    });
    y += 10;
    let numberCounter = 0;
    for (const block of blocks) {
      numberCounter = block.kind === 'number' ? (block.number ?? numberCounter + 1) : 0;
      let prefix = '';
      let fontStyle: 'normal' | 'italic' | 'bold' = 'normal';
      let fontSize = 11.5;
      let indent = 0;
      if (block.kind === 'h2') {
        fontStyle = 'bold';
        fontSize = 14;
      } else if (block.kind === 'h3') {
        fontStyle = 'bold';
        fontSize = 12.5;
      } else if (block.kind === 'quote') {
        fontStyle = 'italic';
        indent = 24;
      } else if (block.kind === 'bullet') {
        prefix = '- ';
        indent = 16;
      } else if (block.kind === 'number') {
        prefix = `${block.number ?? 1}. `;
        indent = 16;
      }
      const lineHeight = fontSize * 1.55;
      doc.setFont('times', fontStyle);
      doc.setFontSize(fontSize);
      doc.setTextColor(32, 36, 32);
      const rawLines = block.text.split('\n');
      const lines: string[] = [];
      rawLines.forEach((raw, i) => {
        const wrapped = doc.splitTextToSize(pdfSafe((i === 0 ? prefix : '') + raw), contentWidth - indent) as string[];
        lines.push(...(wrapped.length ? wrapped : ['']));
      });
      if (block.kind === 'h2' || block.kind === 'h3') {
        y += 8;
        ensure(lineHeight * 2);
      }
      for (const line of lines) {
        ensure(lineHeight);
        doc.text(line, marginX + indent, y);
        y += lineHeight;
      }
      y += fontSize * 0.55;
    }
  });

  if (!pageStarted) {
    newPage();
    doc.setFont('times', 'italic');
    doc.setFontSize(12);
    doc.text('This manuscript has no written chapters yet.', pageWidth / 2, marginTop + 20, { align: 'center' });
  }

  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(140, 140, 134);
    if (i > 1) doc.text(`${i}`, pageWidth / 2, pageHeight - 36, { align: 'center' });
  }
  return doc.output('blob');
}

export async function exportProjectFile(
  project: Project,
  chapters: Chapter[],
  format: ExportFormat,
  scopeChapterId?: string,
): Promise<{ blob: Blob; filename: string; chapters: Chapter[] }> {
  const scope = scopeChapterId ? chapters.filter((c) => c.id === scopeChapterId) : orderedChapters(chapters);
  const base = slugify(project.title) + (scopeChapterId && scope[0] ? `-${slugify(scope[0].title)}` : '');
  if (format === 'txt') {
    return { blob: new Blob([buildTxt(project, scope)], { type: 'text/plain;charset=utf-8' }), filename: `${base}.txt`, chapters: scope };
  }
  if (format === 'md') {
    return { blob: new Blob([buildMarkdown(project, scope)], { type: 'text/markdown;charset=utf-8' }), filename: `${base}.md`, chapters: scope };
  }
  if (format === 'docx') {
    return { blob: await buildDocx(project, scope), filename: `${base}.docx`, chapters: scope };
  }
  return { blob: await buildPdf(project, scope), filename: `${base}.pdf`, chapters: scope };
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function plainPreview(html: string, max = 600): string {
  const text = htmlToPlainText(html);
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export function chapterWordTotal(chapters: Chapter[]): number {
  return chapters.reduce((sum, c) => sum + countWords(htmlToPlainText(c.content)), 0);
}
