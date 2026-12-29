import { describe, expect, it } from 'vitest';
import { runLocalChat } from '../src/lib/ai/chat';
import { createSampleWorkspace } from '../src/db/seed';
import { htmlToPlainText } from '../src/lib/text';
import type { ChatHints, ChatRequest } from '../src/types';

function fixture(): { hints: ChatHints; text: string } {
  const { project, data } = createSampleWorkspace();
  const sorted = [...data.chapters].sort((a, b) => a.order - b.order);
  const chapter = sorted[0];
  const plain = htmlToPlainText(chapter.content);
  const lines = plain.split('\n').map((l) => l.trim()).filter(Boolean);
  return {
    text: plain,
    hints: {
      projectTitle: project.title,
      chapterTitle: chapter.title,
      chapterTitles: sorted.map((c) => c.title),
      characters: data.characters.map((c) => ({ name: c.name, role: c.role, motivation: c.motivation, voice: c.voice })),
      threads: data.plotThreads.map((t) => ({ title: t.title, type: t.type, status: t.status })),
      places: data.settings.map((s) => s.name),
      lastLine: lines[lines.length - 1] ?? '',
    },
  };
}

function ask(message: string, extra?: Partial<ChatRequest>) {
  const { hints, text } = fixture();
  return runLocalChat(
    {
      messages: [{ role: 'user', content: message }],
      context: `Project: ${hints.projectTitle}`,
      text,
      form: 'Novel · Mystery',
      hints,
      ...extra,
    },
    hints,
  );
}

describe('offline chat engine', () => {
  it('answers a greeting and explains what it can do', () => {
    const hi = ask('Hello');
    expect(hi.provider).toBe('local');
    expect(hi.text.toLowerCase()).toMatch(/hello/);
    const help = ask('What can you do?');
    expect(help.text).toMatch(/Actions tab/i);
  });

  it('gives concrete next-step directions grounded in the story bible', () => {
    const res = ask('I am stuck — what should happen next?');
    expect(res.text).toMatch(/Three directions/i);
    expect(res.text).toMatch(/Mara/);
    expect(res.text.split('\n').filter((l) => l.startsWith('• ')).length).toBeGreaterThanOrEqual(3);
  });

  it('uses real chapter evidence when asked whether the chapter works', () => {
    const res = ask('Is this chapter working?');
    expect(res.text).toMatch(/Tension reads \d+\/100/);
    expect(res.text).toMatch(/words/);
    expect(res.text).toMatch(/Sensory/i);
    expect(res.text).toMatch(/Dialogue/);
  });

  it('supports craft topics, names, titles and outlines', () => {
    expect(ask('How do I make the dialogue feel natural?').text).toMatch(/verbal tell/i);
    expect(ask('Any name ideas for a new character?').text).toMatch(/same key|Anglo-Saxon|offbeat/i);
    expect(ask('Help me pick a title').text).toMatch(/Title directions/i);
    expect(ask('Outline my novel').text).toMatch(/Midpoint reversal/i);
    expect(ask('Give me a twist').text).toMatch(/Twists that grow/i);
  });

  it('edits a quoted passage inline without touching the manuscript', () => {
    const res = ask('Please proofread: "She dont know what happend , teh light was wierd."');
    expect(res.text).toMatch(/Proofread version/i);
    expect(res.text).toContain("don't");
    expect(res.text).toContain('weird');
    expect(res.text).toMatch(/Nothing has been changed|never edits/i);
  });

  it('falls back to a grounded conversation when no intent matches', () => {
    const res = ask('I keep circling the scene where the harbour freezes.');
    expect(res.text).toMatch(/Let’s talk through/);
    expect(res.text.length).toBeGreaterThan(120);
  });
});
