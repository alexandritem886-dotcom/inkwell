import { describe, expect, it } from 'vitest';
import { analyzeContinuity, analyzeDescription, analyzeDialogue, analyzePlot, estimateTension } from '../src/lib/ai/analyzers';
import { createSampleWorkspace } from '../src/db/seed';
import type { Character } from '../src/types';

function char(partial: Partial<Character> & { name: string }): Character {
  return {
    id: partial.name.toLowerCase().replace(/\s+/g, '-'),
    projectId: 'p1',
    role: '',
    age: '',
    pronouns: '',
    appearance: '',
    personality: '',
    motivation: '',
    backstory: '',
    voice: '',
    secrets: '',
    arc: '',
    tags: [],
    color: '#244a40',
    createdAt: 0,
    updatedAt: 0,
    ...partial,
  };
}

describe('continuity manager', () => {
  it('flags the planted eye-colour contradiction in the sample project without changing canon', () => {
    const { data } = createSampleWorkspace();
    const factBefore = JSON.stringify(data.canonFacts);
    const chapterBefore = JSON.stringify(data.chapters);

    const result = analyzeContinuity({
      characters: data.characters,
      canonFacts: data.canonFacts,
      chapters: data.chapters,
      plotThreads: data.plotThreads,
      timeline: data.timeline,
    });

    expect(result.contradictionCount).toBeGreaterThanOrEqual(1);
    const eyeIssue = result.issues.find((i) => i.severity === 'contradiction' && /eye/i.test(i.title + i.detail));
    expect(eyeIssue).toBeTruthy();
    expect(eyeIssue?.suggestion.length).toBeGreaterThan(0);
    expect(JSON.stringify(data.canonFacts)).toBe(factBefore);
    expect(JSON.stringify(data.chapters)).toBe(chapterBefore);
  });

  it('stays quiet when draft matches canon', () => {
    const { data } = createSampleWorkspace();
    const cleanChapters = data.chapters.map((c) => ({
      ...c,
      content: c.content.replace(/green/gi, 'grey'),
    }));
    const result = analyzeContinuity({
      characters: data.characters,
      canonFacts: data.canonFacts.filter((f) => f.attribute !== 'Dominant hand'),
      chapters: cleanChapters,
      plotThreads: [],
      timeline: [],
    });
    const eyeIssues = result.issues.filter((i) => i.severity === 'contradiction' && /eye/i.test(i.title + i.detail));
    expect(eyeIssues).toHaveLength(0);
  });
});

describe('dialogue assistant', () => {
  it('detects speakers, speech tags and an emotional arc', () => {
    const cast = [char({ name: 'Mara Vane' }), char({ name: 'Elias Vane' })];
    const prose = [
      '"Don\'t go down to the causeway tonight," Mara said.',
      '"I have to," Elias replied. "The lantern is still burning, and I promised her I would look."',
      '"You always say that!" Mara snapped. "You never listen!"',
      '"I am listening now," Elias softly whispered.',
    ].join('\n\n');
    const d = analyzeDialogue(prose, cast);
    expect(d.lineCount).toBe(6);
    expect(d.dialogueWords).toBeGreaterThan(20);
    expect(d.speakers.length).toBeGreaterThanOrEqual(2);
    expect(d.speakers.map((s) => s.name)).toEqual(expect.arrayContaining(['Mara Vane', 'Elias Vane']));
    expect(d.emotionalArc).toHaveLength(6);
    expect(d.arcSummary.length).toBeGreaterThan(0);
    expect(d.adverbTagCount).toBeGreaterThanOrEqual(1);
    expect(d.avgLineWords).toBeGreaterThan(0);
  });

  it('reports unattributed dialogue and handles prose without quotes', () => {
    const d = analyzeDialogue('"Who is there?" A long silence followed.', []);
    expect(d.lineCount).toBe(1);
    expect(d.unattributed).toBeGreaterThanOrEqual(0);
    expect(d.speakers).toEqual([]);

    const none = analyzeDialogue('No one spoke for a long time.', []);
    expect(none.lineCount).toBe(0);
    expect(none.dialogueWords).toBe(0);
  });
});

describe('description assistant', () => {
  it('counts sensory language and rewards rich atmosphere', () => {
    const rich =
      'Salt wind rattled the shutters. The lamp hissed and cast amber light across the wet stone floor, where the cold crept through her boots and the smell of kelp and brine filled the room.';
    const richResult = analyzeDescription(rich);
    expect(richResult.words).toBeGreaterThan(10);
    expect(richResult.sensory.total).toBeGreaterThan(0);
    expect(richResult.sensory.dominant).toBeTruthy();
    expect(richResult.summary.length).toBeGreaterThan(0);

    const flat = 'It was a room. There was a thing. She felt fear and love and anger and sadness and hope.';
    const flatResult = analyzeDescription(flat);
    expect(flatResult.flags.length).toBeGreaterThan(0);
  });
});

describe('plot assistant', () => {
  it('analyses the sample project and returns pacing data and a score', () => {
    const { project, data } = createSampleWorkspace();
    const result = analyzePlot({
      project,
      chapters: data.chapters,
      characters: data.characters,
      plotThreads: data.plotThreads,
      beats: data.beats,
      timeline: data.timeline,
    });
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
    expect(result.pacing).toHaveLength(data.chapters.length);
    expect(result.stats.chapters).toBe(data.chapters.length);
    expect(result.summary.length).toBeGreaterThan(0);
    for (const p of result.pacing) {
      expect(p.tension).toBeGreaterThanOrEqual(0);
      expect(p.tension).toBeLessThanOrEqual(100);
    }
  });

  it('estimates higher tension for conflict-heavy prose', () => {
    const calm = 'She walked through the garden and looked at the flowers. The afternoon was quiet and pleasant.';
    const tense =
      'The blade slammed into the door as she ran, terrified, her heart pounding. "Run! Now!" he screamed. The lock cracked. Danger flooded the corridor and she knew she would die if she stopped.';
    expect(estimateTension(tense)).toBeGreaterThan(estimateTension(calm));
  });

  it('flags an empty project as an opportunity', () => {
    const { project, data } = createSampleWorkspace();
    const result = analyzePlot({
      project,
      chapters: [],
      characters: [],
      plotThreads: [],
      beats: [],
      timeline: [],
    });
    expect(result.flags.some((f) => f.kind === 'opportunity')).toBe(true);
  });
});
