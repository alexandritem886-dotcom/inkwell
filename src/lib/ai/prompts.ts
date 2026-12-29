import type { Project, WorkspaceData } from '../../types';
import { htmlToPlainText, countWords } from '../text';

export function buildStoryContext(
  project: Project,
  data: Pick<WorkspaceData, 'chapters' | 'characters' | 'canonFacts' | 'plotThreads' | 'settings'>,
  chapterId?: string,
): string {
  const chapter = chapterId ? data.chapters.find((c) => c.id === chapterId) : undefined;
  const lines: string[] = [];
  lines.push(`Project: ${project.title}`);
  lines.push(`Form: ${project.type}`);
  lines.push(`Genre: ${project.genre || 'unspecified'}`);
  if (project.synopsis.trim()) lines.push(`Synopsis: ${project.synopsis.trim().slice(0, 700)}`);
  const chars = data.characters
    .slice(0, 10)
    .map((c) => {
      const bits = [c.role, c.motivation ? `wants: ${c.motivation}` : '', c.voice ? `voice: ${c.voice}` : '']
        .filter(Boolean)
        .join('; ');
      return `${c.name}${bits ? ` (${bits})` : ''}`;
    })
    .join('; ');
  lines.push(`Characters: ${chars || 'none yet'}`);
  const facts = data.canonFacts
    .filter((f) => f.status === 'active')
    .slice(0, 14)
    .map((f) => `${f.subject} — ${f.attribute}: ${f.value}`)
    .join('; ');
  lines.push(`Canon (do not contradict): ${facts || 'none recorded'}`);
  const threads = data.plotThreads
    .filter((t) => t.status === 'open')
    .slice(0, 10)
    .map((t) => `[${t.type}] ${t.title}`)
    .join('; ');
  lines.push(`Open threads: ${threads || 'none yet'}`);
  const places = data.settings
    .slice(0, 6)
    .map((s) => `${s.name}${s.kind ? ` (${s.kind})` : ''}`)
    .join('; ');
  if (places) lines.push(`Settings: ${places}`);
  if (chapter) {
    lines.push(`Chapter: ${chapter.title}`);
    if (chapter.summary.trim()) lines.push(`Chapter summary: ${chapter.summary.trim().slice(0, 500)}`);
  }
  return lines.join('\n');
}

export function prepareTextForCloud(action: string, text: string): string {
  const max = 14000;
  if (text.length <= max) return text;
  if (action === 'continue') return text.slice(-max);
  return `${text.slice(0, max)}\n\n[...middle of the selection omitted for length...]`;
}

export function extractText(html: string): string {
  return htmlToPlainText(html);
}

export function chapterWordCount(html: string): number {
  return countWords(htmlToPlainText(html));
}
