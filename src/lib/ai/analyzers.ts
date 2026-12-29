import type {
  CanonFact,
  Chapter,
  Character,
  PlotBeat,
  PlotThread,
  Project,
  TimelineEvent,
} from '../../types';
import { countWords, htmlToPlainText, splitWords } from '../text';
import {
  countMatches,
  findCliches,
  findFilterPhrases,
  proseStats,
  sensoryCounts,
  sensoryKeywordsIn,
  splitSentences,
  type SensoryCategory,
} from './prose';

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

// =====================================================================
// DIALOGUE
// =====================================================================

const SPEECH_VERBS = [
  'said', 'asked', 'replied', 'whispered', 'murmured', 'answered', 'shouted', 'snapped', 'muttered',
  'called', 'added', 'continued', 'breathed', 'growled', 'laughed', 'sighed', 'hissed', 'said softly',
  'cried', 'begged', 'admitted', 'agreed', 'warned', 'suggested', 'repeated', 'insisted', 'announced',
  'mumbled', 'stammered', 'yelled', 'roared', 'offered', 'countered', 'conceded', 'teased', 'pleaded',
];

const SAID_VERBS = new Set(['said', 'asked', 'replied', 'answered', 'added', 'continued', 'called', 'told', 'repeated', 'admitted', 'agreed', 'suggested', 'announced', 'offered', 'countered', 'conceded', 'insisted']);

const POSITIVE_WORDS = new Set([
  'love', 'loved', 'happy', 'joy', 'glad', 'hope', 'hoped', 'warm', 'smile', 'smiled', 'laugh', 'laughed',
  'safe', 'trust', 'trusted', 'kind', 'gentle', 'sweet', 'good', 'great', 'wonderful', 'home', 'friend',
  'friends', 'please', 'thank', 'thanks', 'welcome', 'forgive', 'forgiven', 'promise', 'beautiful', 'bright',
  'relief', 'relieved', 'calm', 'peace', 'yes', 'stay', 'together', 'dear', 'lovely', 'brave', 'proud',
]);

const NEGATIVE_WORDS = new Set([
  'no', 'not', 'never', 'hate', 'hated', 'angry', 'fear', 'afraid', 'scared', 'terrified', 'danger',
  'dangerous', 'die', 'dead', 'death', 'kill', 'hurt', 'pain', 'sorry', 'sad', 'cry', 'cried', 'tears',
  'lie', 'liar', 'lied', 'wrong', 'stop', 'leave', 'gone', 'lost', 'alone', 'broken', 'break', 'betray',
  'betrayed', 'betrayal', 'threat', 'threatened', 'warning', 'careful', 'trouble', 'problem', 'fault',
  'blame', 'shut', 'quiet', 'enough', 'cannot', "can't", "won't", "don't", "didn't", 'useless', 'fool',
  'stupid', 'cold', 'dark', 'trapped', 'trap', 'secret', 'hide', 'hidden', 'guilty', 'shame', 'blood',
]);

export interface DialogueLine {
  index: number;
  text: string;
  words: number;
  speaker: string | null;
  characterId: string | null;
  tag: string | null;
  adverbTag: string | null;
  score: number;
}

export interface DialogueAnalysis {
  lineCount: number;
  dialogueWords: number;
  dialogueRatio: number;
  avgLineWords: number;
  lines: DialogueLine[];
  speakers: {
    characterId: string | null;
    name: string;
    lines: number;
    avgWords: number;
    contractionPct: number;
    questionPct: number;
    exclamationPct: number;
    color: string;
  }[];
  unattributed: number;
  saidCount: number;
  colorfulCount: number;
  adverbTagCount: number;
  adverbTags: string[];
  longSpeeches: { index: number; words: number; excerpt: string }[];
  emotionalArc: { index: number; score: number }[];
  arcSummary: string;
  notes: string[];
}

function resolveCharacter(rawName: string | null, characters: Character[]): Character | null {
  if (!rawName) return null;
  const lower = rawName.toLowerCase().trim();
  return (
    characters.find((c) => c.name.toLowerCase() === lower) ??
    characters.find((c) => c.name.toLowerCase().split(/\s+/)[0] === lower.split(/\s+/)[0]) ??
    null
  );
}

function emotionScore(text: string): number {
  const words = splitWords(text.toLowerCase());
  if (!words.length) return 0;
  let sum = 0;
  for (const w of words) {
    if (POSITIVE_WORDS.has(w)) sum += 1;
    if (NEGATIVE_WORDS.has(w)) sum -= 1;
  }
  const magnitude = Math.abs(sum) / Math.sqrt(words.length);
  const punctuated = /[!]/.test(text) ? 0.12 : 0;
  const base = sum === 0 ? 0 : Math.sign(sum) * (magnitude + punctuated);
  return Math.max(-1, Math.min(1, base));
}

function arcTone(score: number): string {
  if (score <= -0.35) return 'hostile or distressed';
  if (score < -0.08) return 'guarded and tense';
  if (score <= 0.08) return 'even';
  if (score < 0.35) return 'warming';
  return 'open and warm';
}

export function analyzeDialogue(text: string, characters: Character[]): DialogueAnalysis {
  const quoteRe = /[“"]([^”"]+)[”"]/g;
  const totalWords = countWords(text);
  const lines: DialogueLine[] = [];
  const adverbTags: string[] = [];
  const tagCounter = new Map<string, number>();
  let dialogueWords = 0;
  let m: RegExpExecArray | null;
  let index = 0;

  while ((m = quoteRe.exec(text))) {
    index += 1;
    const quote = m[1].trim();
    const words = countWords(quote);
    if (!words) continue;
    dialogueWords += words;

    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 90).split(/\n/)[0];
    const before = text.slice(Math.max(0, m.index - 90), m.index).split(/\n/).pop() ?? '';

    let rawName: string | null = null;
    let tag: string | null = null;
    let adverbTag: string | null = null;

    const verbsPattern = SPEECH_VERBS.join('|');
    const afterName = after.match(new RegExp(`^\\s*,?\\s*([A-Z][a-z]+(?:\\s[A-Z][a-z]+)?)\\s+((?:\\w+ly\\s+)?(?:${verbsPattern}))\\b`));
    const afterVerbName = after.match(new RegExp(`^\\s*,?\\s*((?:\\w+ly\\s+)?(?:${verbsPattern}))\\s+([A-Z][a-z]+(?:\\s[A-Z][a-z]+)?)\\b`));
    const beforeName = before.match(new RegExp(`([A-Z][a-z]+(?:\\s[A-Z][a-z]+)?)\\s+((?:\\w+ly\\s+)?(?:${verbsPattern}))\\s*[,:]?\\s*$`));
    const beforeVerbName = before.match(new RegExp(`((?:\\w+ly\\s+)?(?:${verbsPattern}))\\s+([A-Z][a-z]+(?:\\s[A-Z][a-z]+)?)\\s*[,:]?\\s*$`));

    if (afterName) {
      rawName = afterName[1];
      tag = afterName[2];
    } else if (afterVerbName) {
      tag = afterVerbName[1];
      rawName = afterVerbName[2];
    } else if (beforeName) {
      rawName = beforeName[1];
      tag = beforeName[2];
    } else if (beforeVerbName) {
      tag = beforeVerbName[1];
      rawName = beforeVerbName[2];
    } else {
      const simpleAfter = after.match(new RegExp(`^\\s*,?\\s*((?:\\w+ly\\s+)?(?:${verbsPattern}))\\b`));
      const simpleBefore = before.match(new RegExp(`\\b((?:\\w+ly\\s+)?(?:${verbsPattern}))\\s*[,:]?\\s*$`));
      tag = simpleAfter?.[1] ?? simpleBefore?.[1] ?? null;
    }

    const advMatch = tag?.match(/^(\w+ly)\s+/);
    if (advMatch) {
      adverbTag = advMatch[1];
      adverbTags.push(`${advMatch[1]} ${tag?.split(/\s+/).pop()}`);
    }
    const baseTag = tag?.replace(/^\w+ly\s+/, '').split(/\s+/)[0] ?? null;
    if (baseTag) tagCounter.set(baseTag, (tagCounter.get(baseTag) ?? 0) + 1);

    const character = resolveCharacter(rawName, characters);
    lines.push({
      index,
      text: quote,
      words,
      speaker: character?.name ?? rawName,
      characterId: character?.id ?? null,
      tag: baseTag,
      adverbTag,
      score: emotionScore(quote),
    });
  }

  const dialogueRatio = totalWords ? dialogueWords / totalWords : 0;
  const avgLineWords = lines.length ? dialogueWords / lines.length : 0;
  const saidCount = [...tagCounter.entries()]
    .filter(([verb]) => SAID_VERBS.has(verb))
    .reduce((sum, [, n]) => sum + n, 0);
  const totalTags = [...tagCounter.values()].reduce((a, b) => a + b, 0);
  const colorfulCount = Math.max(0, totalTags - saidCount);

  const speakers = characters
    .map((c) => {
      const own = lines.filter((l) => l.characterId === c.id);
      const ownWords = own.reduce((sum, l) => sum + l.words, 0);
      const contractions = own.filter((l) => /['’](?:t|s|re|ve|ll|d|m)\b/i.test(l.text)).length;
      return {
        characterId: c.id,
        name: c.name,
        lines: own.length,
        avgWords: own.length ? ownWords / own.length : 0,
        contractionPct: own.length ? Math.round((contractions / own.length) * 100) : 0,
        questionPct: own.length ? Math.round((own.filter((l) => /\?/.test(l.text)).length / own.length) * 100) : 0,
        exclamationPct: own.length ? Math.round((own.filter((l) => /!/.test(l.text)).length / own.length) * 100) : 0,
        color: c.color,
      };
    })
    .filter((s) => s.lines > 0);

  const unattributed = lines.filter((l) => !l.speaker).length;
  const longSpeeches = lines
    .filter((l) => l.words > 55)
    .map((l) => ({ index: l.index, words: l.words, excerpt: `${l.text.slice(0, 90)}${l.text.length > 90 ? '…' : ''}` }));

  const emotionalArc = lines.map((l) => ({ index: l.index, score: Number(l.score.toFixed(2)) }));
  let arcSummary = 'No quoted dialogue found in this passage yet.';
  if (emotionalArc.length) {
    const third = Math.max(1, Math.floor(emotionalArc.length / 3));
    const avg = (arr: typeof emotionalArc) => arr.reduce((s, p) => s + p.score, 0) / Math.max(1, arr.length);
    const start = avg(emotionalArc.slice(0, third));
    const end = avg(emotionalArc.slice(-third));
    const delta = end - start;
    if (emotionalArc.length === 1) {
      arcSummary = `One line, reading as ${arcTone(start)}.`;
    } else if (delta > 0.22) {
      arcSummary = `Thaws across the passage: ${arcTone(start)} at the start → ${arcTone(end)} by the end.`;
    } else if (delta < -0.22) {
      arcSummary = `Turns colder: ${arcTone(start)} at the start → ${arcTone(end)} by the end.`;
    } else {
      arcSummary = `Holds a fairly steady temperature (${arcTone((start + end) / 2)}) from first line to last.`;
    }
  }

  const notes: string[] = [];
  if (lines.length === 0) {
    notes.push('No quoted dialogue was detected. Use “double quotes” or “curly quotes” around spoken lines.');
  } else {
    notes.push(
      `${lines.length} line${lines.length === 1 ? '' : 's'} of dialogue carry ${Math.round(dialogueRatio * 100)}% of the passage (average ${avgLineWords.toFixed(1)} words per line).`,
    );
    if (unattributed > lines.length * 0.5 && lines.length >= 3) {
      notes.push(`${unattributed} of ${lines.length} lines have no clearly attributed speaker. A reader may lose track during quick exchanges.`);
    } else if (unattributed > 0) {
      notes.push(`${unattributed} line${unattributed === 1 ? '' : 's'} without a named attribution — fine in a two-hander, risky in a crowded scene.`);
    } else {
      notes.push('Every line has a named speaker cue, so attribution stays clear.');
    }
    if (adverbTags.length > 0) {
      notes.push(`${adverbTags.length} adverb tag${adverbTags.length === 1 ? '' : 's'} (${adverbTags.slice(0, 3).join(', ')}). Strong verbs or a beat of action usually carry tone better than “-ly” said.`);
    }
    if (longSpeeches.length) {
      notes.push(`${longSpeeches.length} speech${longSpeeches.length === 1 ? '' : 'es'} runs over 55 words. Consider breaking it with a reaction or an interruption.`);
    }
    if (colorfulCount > Math.max(2, saidCount)) {
      notes.push(`Colourful speech tags (${colorfulCount}) outweigh plain “said/asked” (${saidCount}). “Said” is nearly invisible; save the vivid tags for moments that need them.`);
    }
    const present = speakers.filter((s) => s.lines > 0);
    if (present.length >= 2) {
      const avgSpread = Math.max(...present.map((s) => s.avgWords)) - Math.min(...present.map((s) => s.avgWords));
      if (avgSpread < 2.5) {
        notes.push(`Voices are similar in length (${present.map((s) => `${s.name.split(' ')[0]} ${s.avgWords.toFixed(0)}w`).join(', ')}). Try giving one character a distinct rhythm, vocabulary, or habit of interruption.`);
      } else {
        const longest = [...present].sort((a, b) => b.avgWords - a.avgWords)[0];
        const shortest = [...present].sort((a, b) => a.avgWords - b.avgWords)[0];
        notes.push(`Voice contrast is visible: ${longest.name.split(' ')[0]} averages ${longest.avgWords.toFixed(0)} words a line, ${shortest.name.split(' ')[0]} ${shortest.avgWords.toFixed(0)}.`);
      }
      const questioner = [...present].sort((a, b) => b.questionPct - a.questionPct)[0];
      if (questioner.questionPct >= 40) notes.push(`${questioner.name.split(' ')[0]} asks questions in ${questioner.questionPct}% of their lines — they drive the scene by probing.`);
      const voiced = new Set(speakers.map((s) => s.characterId));
      const missing = characters.filter((c) => !voiced.has(c.id) && characters.length <= 6);
      if (missing.length && missing.length <= 2) {
        notes.push(`No attributed lines for ${missing.map((c) => c.name).join(' and ')} in this passage.`);
      }
    }
    if (avgLineWords > 32) {
      notes.push(`Dialogue averages ${avgLineWords.toFixed(0)} words a line. Most speech lands harder under 25; look for places to cut or interrupt.`);
    } else if (avgLineWords < 4 && lines.length >= 4) {
      notes.push('Lines are very short on average. Make sure the exchange still carries information or shifts power.');
    }
    notes.push(`Emotional progression: ${arcSummary}`);
  }

  return {
    lineCount: lines.length,
    dialogueWords,
    dialogueRatio,
    avgLineWords,
    lines,
    speakers,
    unattributed,
    saidCount,
    colorfulCount,
    adverbTagCount: adverbTags.length,
    adverbTags,
    longSpeeches,
    emotionalArc,
    arcSummary,
    notes,
  };
}

// =====================================================================
// DESCRIPTION
// =====================================================================

export interface DescriptionFlag {
  type: 'cliche' | 'adverbs' | 'long' | 'adjectives' | 'filter' | 'abstraction' | 'balance';
  title: string;
  detail: string;
  excerpt?: string;
}

export interface DescriptionAnalysis {
  sensory: ReturnType<typeof sensoryCounts>;
  keywords: Partial<Record<SensoryCategory, string[]>>;
  words: number;
  flags: DescriptionFlag[];
  strengths: string[];
  notes: string[];
  summary: string;
}

const ABSTRACT_EMOTIONS = [
  'love', 'hate', 'fear', 'anger', 'sadness', 'joy', 'despair', 'happiness', 'grief', 'anxiety', 'hope',
  'jealousy', 'guilt', 'shame', 'longing', 'excitement', 'nervousness', 'frustration', 'relief',
  'disappointment', 'loneliness', 'terror', 'delight', 'misery', 'panic',
];

export function analyzeDescription(text: string): DescriptionAnalysis {
  const stats = proseStats(text);
  const sensory = sensoryCounts(text);
  const keywords = sensoryKeywordsIn(text);
  const flags: DescriptionFlag[] = [];
  const strengths: string[] = [];
  const sentences = splitSentences(text);

  if (stats.words === 0) {
    return {
      sensory,
      keywords,
      words: 0,
      flags: [],
      strengths: [],
      notes: ['Nothing to describe yet. Write or paste a scene in the editor first.'],
      summary: 'No prose to analyse.',
    };
  }

  if (sensory.total === 0) {
    flags.push({
      type: 'balance',
      title: 'No sensory anchors detected',
      detail: 'The passage works in ideas or action only. Ground one moment in a specific sight, sound, smell, texture or taste.',
    });
  } else if (sensory.per100 < 2) {
    flags.push({
      type: 'balance',
      title: 'Sensory detail is sparse',
      detail: `Only ${sensory.total} sensory image${sensory.total === 1 ? '' : 's'} in ${stats.words} words (${sensory.per100.toFixed(1)} per 100). One or two precise physical details will do more than a paragraph of scenery.`,
    });
  }

  const categories: SensoryCategory[] = ['sight', 'sound', 'smell', 'taste', 'touch'];
  const covered = categories.filter((c) => sensory[c] > 0);
  if (sensory.total >= 4) {
    if (sensory.dominant && sensory[sensory.dominant] / sensory.total > 0.68 && covered.length <= 3) {
      const others = categories.filter((c) => c !== sensory.dominant && sensory[c] === 0);
      flags.push({
        type: 'balance',
        title: `Sight-heavy imagery (${Math.round((sensory[sensory.dominant] / sensory.total) * 100)}%)`,
        detail: `Try adding ${others.slice(0, 2).join(' or ') || 'another sense'} somewhere so the scene engages more than the eyes.`,
      });
    }
    if (sensory.per100 > 12) {
      flags.push({
        type: 'balance',
        title: 'Imagery is very dense',
        detail: `${sensory.per100.toFixed(1)} sensory images per 100 words. Make sure each one earns its place; trimming the weakest can make the strongest hit harder.`,
      });
    }
    if (covered.length >= 3 || sensory.per100 >= 3) {
      strengths.push(
        `Concrete sensory grounding: ${sensory.total} images across ${covered.length} sense${covered.length === 1 ? '' : 's'} (${covered.join(', ')}).`,
      );
    }
  }

  if (stats.adverbRatio > 0.045) {
    flags.push({
      type: 'adverbs',
      title: 'Adverb-heavy prose',
      detail: `${(stats.adverbRatio * 100).toFixed(1)}% of words are “-ly” adverbs (${stats.adverbs}). Replace the weakest with a more precise verb or noun.`,
    });
  }

  if (stats.cliches.length) {
    for (const c of stats.cliches.slice(0, 3)) {
      flags.push({
        type: 'cliche',
        title: `Stock phrase: “${c.name}”`,
        detail: 'This image has been used so often that it arrives pre-assembled. Swap it for something specific to this place, body or moment.',
      });
    }
  }

  for (const sentence of sentences) {
    const words = splitWords(sentence);
    const commas = (sentence.match(/,/g) ?? []).length;
    const adverbCount = words.filter((w) => /ly$/i.test(w) && w.length > 4).length;
    const adjectiveish = countMatches(sentence, '\\b(?:[a-z]+(?:ous|ful|ive|al|ic|less|ish|some|ary|ory))\\b');
    const hasCliche = findCliches(sentence).length > 0;
    if (words.length >= 30 && (commas >= 4 || adverbCount >= 2 || hasCliche || adjectiveish >= 4)) {
      flags.push({
        type: 'long',
        title: 'Possible purple patch',
        detail: `A ${words.length}-word sentence stacks ${commas + 1} clauses with ${adverbCount} adverb${adverbCount === 1 ? '' : 's'}${adjectiveish ? ` and ${adjectiveish} ornate adjectives` : ''}. Keep the best image and let it stand alone.`,
        excerpt: sentence.length > 160 ? `${sentence.slice(0, 160)}…` : sentence,
      });
    }
  }

  const stackingRe = /\b(?:[A-Za-z]+(?:ous|ful|ive|al|ic|less|ish|ed|ing)\s+){3,}[A-Za-z]+\b/gi;
  const stacks = text.match(stackingRe);
  if (stacks?.length) {
    flags.push({
      type: 'adjectives',
      title: 'Adjective stacking',
      detail: `${stacks.length} phrase${stacks.length === 1 ? '' : 's'} pile three or more modifiers onto one noun. Keep the one detail that does the most work.`,
      excerpt: stacks[0],
    });
  }

  const abstractCounts = new Map<string, number>();
  const lower = text.toLowerCase();
  for (const word of ABSTRACT_EMOTIONS) {
    const n = (lower.match(new RegExp(`\\b${word}\\b`, 'g')) ?? []).length;
    if (n) abstractCounts.set(word, n);
  }
  const abstractTotal = [...abstractCounts.values()].reduce((a, b) => a + b, 0);
  if (abstractTotal > 0 && abstractTotal >= Math.max(2, sensory.total)) {
    const top = [...abstractCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    flags.push({
      type: 'abstraction',
      title: 'Emotions named more than rendered',
      detail: `${top.map(([w, n]) => `“${w}” ×${n}`).join(', ')}. Translate one abstract feeling into a physical sensation or a concrete detail the character notices.`,
    });
  }

  const filters = findFilterPhrases(text).filter((f) => ['saw', 'heard', 'felt', 'noticed', 'watched', 'looked', 'seemed', 'realized', 'realised'].includes(f.phrase));
  const filterTotal = filters.reduce((sum, f) => sum + f.count, 0);
  if (filterTotal >= 3) {
    flags.push({
      type: 'filter',
      title: 'Filter words distance the reader',
      detail: `${filters.map((f) => `“${f.phrase}” ×${f.count}`).join(', ')}. Try removing the filter and stating what is seen, heard or felt directly.`,
    });
  }

  if (stats.avgSentence >= 10 && stats.avgSentence <= 24) {
    strengths.push(`Sentence rhythm is controlled (average ${stats.avgSentence.toFixed(1)} words), giving images room without sprawling.`);
  }
  if (!stats.cliches.length) strengths.push('No stock similes or clichés detected.');
  if (stats.adverbRatio <= 0.03) strengths.push('Few “-ly” adverbs — the verbs and nouns are doing the work.');
  if (!strengths.length) strengths.push('The scene has a clear subject; the suggestions above are about sharpening delivery, not changing it.');

  const notes: string[] = [];
  notes.push(
    `Sensory map: sight ${sensory.sight} · sound ${sensory.sound} · smell ${sensory.smell} · taste ${sensory.taste} · touch ${sensory.touch} (${sensory.per100.toFixed(1)} per 100 words).`,
  );
  if (keywords.sound?.length) notes.push(`Sounds detected: ${keywords.sound.slice(0, 5).join(', ')}.`);
  if (keywords.touch?.length) notes.push(`Touch / temperature detected: ${keywords.touch.slice(0, 5).join(', ')}.`);
  notes.push(...strengths.map((s) => `Strength: ${s}`));
  notes.push(...flags.map((f) => `${f.type === 'cliche' ? 'Cliché' : f.type === 'long' ? 'Purple patch' : f.type === 'adverbs' ? 'Adverbs' : f.type === 'adjectives' ? 'Modifiers' : f.type === 'filter' ? 'Filter words' : f.type === 'abstraction' ? 'Abstraction' : 'Balance'}: ${f.title} — ${f.detail}`));

  const summary = `${stats.words} words · ${sensory.total} sensory images (${sensory.per100.toFixed(1)}/100) · ${flags.length} note${flags.length === 1 ? '' : 's'} for revision.`;
  return { sensory, keywords, words: stats.words, flags, strengths, notes, summary };
}

// =====================================================================
// PLOT
// =====================================================================

const CONFLICT_WORDS = [
  'but', 'however', 'refused', 'refuse', 'demanded', 'threatened', 'threat', 'danger', 'dangerous',
  'afraid', 'fear', 'terrified', 'angry', 'furious', 'shouted', 'screamed', 'yelled', 'ran', 'grabbed',
  'pulled', 'slammed', 'broke', 'broken', 'blood', 'dead', 'death', 'kill', 'killed', 'gun', 'knife',
  'fire', 'storm', 'flood', 'flooded', 'betray', 'betrayed', 'lied', 'liar', 'secret', 'secrets', 'trap',
  'warning', 'warned', 'stop', 'gone', 'missing', 'lost', 'must', 'never', 'no', 'not', 'without', 'against',
  'struggled', 'fought', 'argument', 'argued', 'snapped', 'shook', 'trembled', 'screamed', 'sob', 'sobbed',
  'locked', 'trapped', 'escaped', 'chased', 'hid', 'hidden', 'disappeared', 'vanished', 'urgent', 'quick',
  'before', 'too late', 'last chance', 'risk', 'cost', 'price', 'lie', 'lies', 'truth',
];

export function estimateTension(text: string): number {
  const words = countWords(text);
  if (!words) return 0;
  const lower = ` ${text.toLowerCase()} `;
  const per100 = (n: number) => (n / words) * 100;
  let conflictHits = 0;
  for (const w of CONFLICT_WORDS) {
    const re = new RegExp(`\\b${escapeRegex(w)}\\b`, 'g');
    conflictHits += (lower.match(re) ?? []).length;
  }
  const sentences = splitSentences(text);
  const lengths = sentences.map((s) => countWords(s));
  const shortRatio = lengths.length ? lengths.filter((n) => n <= 8).length / lengths.length : 0;
  const longRatio = lengths.length ? lengths.filter((n) => n > 26).length / lengths.length : 0;
  const questionDensity = per100((text.match(/\?/g) ?? []).length);
  const exclaimDensity = per100((text.match(/!/g) ?? []).length);
  let score = 28;
  score += Math.min(32, per100(conflictHits) * 4.2);
  score += Math.min(12, shortRatio * 22);
  score += Math.min(8, questionDensity * 6 + exclaimDensity * 5);
  score -= Math.min(14, longRatio * 18);
  score -= Math.min(8, Math.max(0, countWords(text) / 1200) * 8);
  return Math.round(Math.max(12, Math.min(96, score)));
}

export interface PlotFlag {
  kind: 'hole' | 'pacing' | 'motivation' | 'opportunity' | 'strength';
  title: string;
  detail: string;
  chapterId?: string;
}

export interface PlotAnalysis {
  score: number;
  pacing: { chapterId: string; title: string; words: number; tension: number }[];
  flags: PlotFlag[];
  stats: {
    chapters: number;
    writtenChapters: number;
    totalWords: number;
    openThreads: number;
    resolvedThreads: number;
    clueCount: number;
    beatsLinked: number;
    beatsTotal: number;
  };
  summary: string;
}

export interface PlotInput {
  project: Project;
  chapters: Chapter[];
  characters: Character[];
  plotThreads: PlotThread[];
  beats: PlotBeat[];
  timeline: TimelineEvent[];
}

export function analyzePlot(input: PlotInput): PlotAnalysis {
  const { chapters, characters, plotThreads, beats, timeline } = input;
  const flags: PlotFlag[] = [];
  const chapterIds = new Set(chapters.map((c) => c.id));
  const chapterById = new Map(chapters.map((c) => [c.id, c]));
  const chapterIndex = new Map(chapters.map((c, i) => [c.id, i]));

  const pacing = chapters.map((c) => {
    const text = htmlToPlainText(c.content);
    const words = countWords(text);
    return { chapterId: c.id, title: c.title, words, tension: estimateTension(text) };
  });
  const written = pacing.filter((p) => p.words > 0);
  const totalWords = pacing.reduce((sum, p) => sum + p.words, 0);
  const avgWords = written.length ? written.reduce((sum, p) => sum + p.words, 0) / written.length : 0;

  if (chapters.length === 0) {
    flags.push({ kind: 'opportunity', title: 'No chapters yet', detail: 'Create a chapter or scene to start mapping the plot.' });
  }

  for (const p of written) {
    if (written.length > 1 && avgWords > 700) {
      if (p.words > avgWords * 1.85 && p.words > 2400) {
        flags.push({
          kind: 'pacing',
          title: `“${p.title}” is much longer than its neighbours`,
          detail: `${p.words.toLocaleString()} words versus an average of ${Math.round(avgWords).toLocaleString()}. Check whether the middle sags, or whether another chapter is underdeveloped.`,
          chapterId: p.chapterId,
        });
      } else if (p.words < avgWords * 0.4 && p.words < 700) {
        flags.push({
          kind: 'pacing',
          title: `“${p.title}” is noticeably short`,
          detail: `${p.words} words against an average of ${Math.round(avgWords).toLocaleString()}. It may read as a fragment or a rush; consider deepening the scene or merging it.`,
          chapterId: p.chapterId,
        });
      }
    }
    const idx = pacing.findIndex((x) => x.chapterId === p.chapterId);
    const prev = pacing[idx - 1];
    const next = pacing[idx + 1];
    if (prev && next && prev.words > 0 && next.words > 0 && p.tension <= 42 && prev.tension >= 58 && next.tension >= 55) {
      flags.push({
        kind: 'pacing',
        title: `Possible sag in “${p.title}”`,
        detail: `Estimated tension dips to ${p.tension} between stronger chapters (${prev.tension} → ${p.tension} → ${next.tension}). If this is the breath before the storm, make the quiet earn its place.`,
        chapterId: p.chapterId,
      });
    }
    if (p.words > 150 && p.tension < 35) {
      flags.push({
        kind: 'opportunity',
        title: `Low conflict energy in “${p.title}”`,
        detail: `Few conflict cues were detected (estimated tension ${p.tension}). Look for a want, obstacle, or deadline you can sharpen in this chapter.`,
        chapterId: p.chapterId,
      });
    }
  }

  // flat stretch of three
  for (let i = 0; i + 2 < written.length; i++) {
    const a = written[i];
    const b = written[i + 1];
    const c = written[i + 2];
    if (Math.abs(a.tension - b.tension) <= 6 && Math.abs(b.tension - c.tension) <= 6 && b.tension < 62) {
      flags.push({
        kind: 'pacing',
        title: 'Three chapters hold the same intensity',
        detail: `“${a.title}”, “${b.title}” and “${c.title}” all sit around tension ${a.tension}. Vary the pressure — a quiet chapter, a spike, or a reversal — so the reader feels the curve.`,
        chapterId: b.chapterId,
      });
      break;
    }
  }

  // open thread checks
  const openThreads = plotThreads.filter((t) => t.status === 'open');
  for (const thread of plotThreads) {
    if (thread.setupChapterId && !chapterIds.has(thread.setupChapterId)) {
      flags.push({
        kind: 'hole',
        title: `“${thread.title}” points to a missing setup chapter`,
        detail: 'The chapter linked as the setup was deleted or is no longer part of this project. Re-link it so continuity checks stay accurate.',
      });
    }
    if (thread.payoffChapterId && !chapterIds.has(thread.payoffChapterId)) {
      flags.push({
        kind: 'hole',
        title: `“${thread.title}” points to a missing payoff chapter`,
        detail: 'The chapter linked as the payoff no longer exists. Re-link or clear the payoff.',
      });
    }
    const setupIdx = thread.setupChapterId ? chapterIndex.get(thread.setupChapterId) : undefined;
    const payoffIdx = thread.payoffChapterId ? chapterIndex.get(thread.payoffChapterId) : undefined;
    if (setupIdx !== undefined && payoffIdx !== undefined && payoffIdx < setupIdx) {
      flags.push({
        kind: 'hole',
        title: `“${thread.title}” is resolved before it is set up`,
        detail: 'The linked payoff chapter comes earlier in the manuscript than the setup. Check the chapter order or the links.',
        chapterId: chapterById.get(thread.payoffChapterId!)?.id,
      });
    }
    if (thread.status === 'open' && setupIdx !== undefined) {
      const setupStage = setupIdx + 1;
      if (written.length >= setupStage && setupStage >= 1) {
        if (thread.type === 'mystery' || thread.type === 'clue' || thread.type === 'promise') {
          flags.push({
            kind: 'hole',
            title: `Unresolved ${thread.type}: “${thread.title}”`,
            detail: `Planted at “${chapterById.get(thread.setupChapterId!)?.title ?? 'an earlier chapter'}” with no payoff chapter yet. Track it deliberately — a clue without a payoff reads as a loose end.`,
            chapterId: thread.setupChapterId ?? undefined,
          });
        } else {
          flags.push({
            kind: 'opportunity',
            title: `Open thread: “${thread.title}”`,
            detail: 'Still marked open. Note what must happen for it to pay off, or whether it is a deliberate series thread.',
            chapterId: thread.setupChapterId ?? undefined,
          });
        }
      }
    }
  }
  if (openThreads.length >= 5) {
    flags.push({
      kind: 'pacing',
      title: `${openThreads.length} open threads are running at once`,
      detail: 'Crowded stories blur. Check that each open thread has a clear next beat, and consider resolving or folding the least essential one.',
    });
  }
  const resolvedThreads = plotThreads.filter((t) => t.status === 'resolved').length;
  const clueCount = plotThreads.filter((t) => t.type === 'clue').length;
  const withPayoff = plotThreads.filter((t) => t.payoffChapterId).length;
  if (withPayoff > 0) {
    flags.push({
      kind: 'strength',
      title: `${withPayoff} thread${withPayoff === 1 ? '' : 's'} linked to a payoff`,
      detail: 'Setup and payoff are explicitly tracked, which makes it harder for promises to slip through the cracks.',
    });
  }

  // motivations
  if (characters.length === 0) {
    flags.push({
      kind: 'motivation',
      title: 'No character profiles yet',
      detail: 'Add your protagonist and key players in Story Architect. A plot is only as strong as the wants that drive it.',
    });
  } else {
    const blank = characters.filter((c) => !c.motivation.trim());
    if (blank.length) {
      flags.push({
        kind: 'motivation',
        title: `${blank.length} character${blank.length === 1 ? '' : 's'} without a stated motivation`,
        detail: `${blank.map((c) => c.name).join(', ')}. Fill in what they want and what they fear losing; weak motivation is the most common cause of a plot that feels engineered.`,
      });
    } else if (characters.length >= 2) {
      flags.push({
        kind: 'strength',
        title: 'Every character profile names a motivation',
        detail: 'Desire is on the record for your cast. Use it as a stress test: when two motivations collide, the strongest scene is usually waiting there.',
      });
    }
  }

  // chapters missing summaries / low dialogue
  const missingSummary = chapters.filter((c) => !c.summary.trim());
  if (missingSummary.length > 0 && chapters.length >= 2) {
    flags.push({
      kind: 'opportunity',
      title: `${missingSummary.length} chapter${missingSummary.length === 1 ? '' : 's'} without a summary`,
      detail: `${missingSummary.slice(0, 3).map((c) => `“${c.title}”`).join(', ')}. Summaries power continuity checks and AI story context.`,
      chapterId: missingSummary[0].id,
    });
  }
  for (const p of written) {
    const chapter = chapterById.get(p.chapterId)!;
    const text = htmlToPlainText(chapter.content);
    if (p.words > 250) {
      const stats = proseStats(text);
      if (stats.dialogueLines === 0 && chapters.length >= 2) {
        flags.push({
          kind: 'opportunity',
          title: `“${p.title}” has no dialogue`,
          detail: 'Narration-only chapters can feel static. If someone wants something from someone else in this chapter, a short exchange would externalise the conflict.',
          chapterId: p.chapterId,
        });
      }
    }
  }

  // beats
  const beatsLinked = beats.filter((b) => b.chapterId && chapterIds.has(b.chapterId)).length;
  if (beats.length === 0) {
    flags.push({
      kind: 'opportunity',
      title: 'No plot outline yet',
      detail: 'Choose a structure in Story Architect and map the major turning points. Outlining makes pacing problems visible before they are written.',
    });
  } else {
    const unlinkedBeats = beats.filter((b) => !b.chapterId || !chapterIds.has(b.chapterId)).length;
    if (unlinkedBeats > 0) {
      flags.push({
        kind: 'opportunity',
        title: `${unlinkedBeats} outline beat${unlinkedBeats === 1 ? '' : 's'} not linked to a chapter`,
        detail: 'Unlinked beats may be missing from the manuscript — or simply not written yet. Link the ones you have drafted.',
      });
    }
    if (beats.length >= 4 && beatsLinked >= Math.ceil(beats.length * 0.4)) {
      flags.push({
        kind: 'strength',
        title: `${beatsLinked} of ${beats.length} beats mapped to chapters`,
        detail: 'Your outline and manuscript are in conversation. That makes structural gaps easier to spot early.',
      });
    }
  }

  // timeline referential integrity
  for (const event of timeline) {
    if (event.chapterId && !chapterIds.has(event.chapterId)) {
      flags.push({
        kind: 'hole',
        title: `Timeline event “${event.title}” links to a missing chapter`,
        detail: 'The chapter for this event was deleted or moved. Re-link it in Story Architect → Timeline.',
      });
    }
  }

  // score
  let score = 76;
  for (const f of flags) {
    if (f.kind === 'hole') score -= 8;
    else if (f.kind === 'pacing') score -= 5;
    else if (f.kind === 'motivation') score -= 5;
    else if (f.kind === 'opportunity') score -= 1.5;
    else if (f.kind === 'strength') score += 2;
  }
  score = Math.round(Math.max(18, Math.min(96, score)));

  const holes = flags.filter((f) => f.kind === 'hole').length;
  const pacingCount = flags.filter((f) => f.kind === 'pacing').length;
  const summary =
    chapters.length === 0
      ? 'No chapters to analyse yet.'
      : `${written.length} written chapter${written.length === 1 ? '' : 's'} · ${totalWords.toLocaleString()} words · ${holes} structural alert${holes === 1 ? '' : 's'} · ${pacingCount} pacing note${pacingCount === 1 ? '' : 's'}.`;

  return {
    score,
    pacing,
    flags,
    stats: {
      chapters: chapters.length,
      writtenChapters: written.length,
      totalWords,
      openThreads: openThreads.length,
      resolvedThreads,
      clueCount,
      beatsLinked,
      beatsTotal: beats.length,
    },
    summary,
  };
}

// =====================================================================
// CONTINUITY
// =====================================================================

export interface ContinuityIssue {
  id: string;
  severity: 'contradiction' | 'warning' | 'note';
  title: string;
  detail: string;
  chapterId?: string;
  chapterTitle?: string;
  factId?: string;
  excerpt?: string;
  suggestion: string;
}

export interface ContinuityInput {
  characters: Character[];
  canonFacts: CanonFact[];
  chapters: Chapter[];
  plotThreads: PlotThread[];
  timeline: TimelineEvent[];
}

export interface ContinuityAnalysis {
  issues: ContinuityIssue[];
  contradictionCount: number;
  warningCount: number;
  checkedFacts: number;
  checkedChapters: number;
  summary: string;
}

const COLOR_WORDS = [
  'black', 'white', 'grey', 'gray', 'blue', 'green', 'brown', 'hazel', 'amber', 'violet', 'purple',
  'red', 'auburn', 'blonde', 'blond', 'silver', 'gold', 'golden', 'emerald', 'sapphire', 'chestnut',
  'copper', 'ginger', 'raven', 'ash', 'stormy', 'dark', 'pale', 'fair', 'olive', 'ice-blue', 'blue-grey',
];

function colorsIn(value: string): string[] {
  const lower = value.toLowerCase();
  return COLOR_WORDS.filter((c) => new RegExp(`\\b${escapeRegex(c)}\\b`).test(lower));
}

export function analyzeContinuity(input: ContinuityInput): ContinuityAnalysis {
  const { canonFacts, chapters, plotThreads, timeline } = input;
  const issues: ContinuityIssue[] = [];
  const seen = new Set<string>();
  const chapterById = new Map(chapters.map((c) => [c.id, c]));
  const chapterIndex = new Map(chapters.map((c, i) => [c.id, i]));
  const chapterPassages = chapters
    .filter((c) => htmlToPlainText(c.content).trim().length > 0)
    .map((c) => ({ chapter: c, text: htmlToPlainText(c.content), sentences: splitSentences(htmlToPlainText(c.content)) }));

  const pushIssue = (issue: ContinuityIssue, dedupeKey: string) => {
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    issues.push(issue);
  };

  const activeFacts = canonFacts.filter((f) => f.status === 'active');
  let checkedFacts = 0;

  for (const fact of activeFacts) {
    const subject = fact.subject.trim();
    if (!subject) continue;
    checkedFacts += 1;
    const subjectRe = new RegExp(`\\b${escapeRegex(subject)}\\b|\\b${escapeRegex(subject.split(/\s+/)[0])}\\b`, 'i');
    const attr = fact.attribute.toLowerCase();
    const canonicalColors = colorsIn(fact.value);

    for (const passage of chapterPassages) {
      for (const sentence of passage.sentences) {
        if (!subjectRe.test(sentence)) continue;

        if (canonicalColors.length > 0 && /\b(eye|eyes|gaze)\b/.test(attr)) {
          const found = new Set<string>();
          const beforeEye = new RegExp(`\\b(${COLOR_WORDS.map(escapeRegex).join('|')})\\s+eyes?\\b`, 'gi');
          const afterEye = new RegExp(
            `\\beyes?\\s+(?:were|was|are|is|looked|seemed|turned|grew|appeared)\\s+(?:a\\s+|an\\s+)?(?:[a-z]+\\s+)?(${COLOR_WORDS.map(escapeRegex).join('|')})\\b`,
            'gi',
          );
          let m: RegExpExecArray | null;
          while ((m = beforeEye.exec(sentence))) found.add(m[1].toLowerCase());
          while ((m = afterEye.exec(sentence))) found.add(m[1].toLowerCase());
          const conflicts = [...found].filter((c) => !canonicalColors.includes(c));
          for (const color of conflicts) {
            pushIssue(
              {
                id: `eye-${fact.id}-${passage.chapter.id}-${color}`,
                severity: 'contradiction',
                title: `Eye colour conflict for ${subject}`,
                detail: `Canon says ${subject}'s ${attr} is “${fact.value}”, but this sentence describes “${color}”.${fact.locked ? ' The canon fact is locked.' : ''}`,
                chapterId: passage.chapter.id,
                chapterTitle: passage.chapter.title,
                factId: fact.id,
                excerpt: sentence,
                suggestion: 'Decide which version is true: revise the chapter, or update the canon fact yourself. INKWELL never changes established facts automatically.',
              },
              `eye-${fact.id}-${passage.chapter.id}-${color}`,
            );
          }
        } else if (canonicalColors.length > 0 && /\bhair\b/.test(attr)) {
          const found = new Set<string>();
          const beforeHair = new RegExp(`\\b(${COLOR_WORDS.map(escapeRegex).join('|')})\\s+(?:[a-z]+\\s+)?hair\\b`, 'gi');
          const afterHair = new RegExp(
            `\\bhair\\s+(?:was|were|is|are|looked|seemed|turned|grew|appeared|fell)\\s+(?:a\\s+|an\\s+)?(?:[a-z]+\\s+)?(${COLOR_WORDS.map(escapeRegex).join('|')})\\b`,
            'gi',
          );
          let m: RegExpExecArray | null;
          while ((m = beforeHair.exec(sentence))) found.add(m[1].toLowerCase());
          while ((m = afterHair.exec(sentence))) found.add(m[1].toLowerCase());
          const conflicts = [...found].filter((c) => !canonicalColors.includes(c));
          for (const color of conflicts) {
            pushIssue(
              {
                id: `hair-${fact.id}-${passage.chapter.id}-${color}`,
                severity: 'contradiction',
                title: `Hair colour conflict for ${subject}`,
                detail: `Canon says ${subject}'s ${attr} is “${fact.value}”, but this sentence describes “${color}”.${fact.locked ? ' The canon fact is locked.' : ''}`,
                chapterId: passage.chapter.id,
                chapterTitle: passage.chapter.title,
                factId: fact.id,
                excerpt: sentence,
                suggestion: 'Decide which version is true: revise the chapter, or update the canon fact yourself. INKWELL never changes established facts automatically.',
              },
              `hair-${fact.id}-${passage.chapter.id}-${color}`,
            );
          }
        } else if (/\bage\b|\baged\b/.test(attr)) {
          const factNums: string[] = fact.value.match(/\d+/g) ?? [];
          if (factNums.length) {
            const agePatterns = [
              new RegExp(`${escapeRegex(subject.split(/\s+/)[0])}[^.!?]{0,50}?(\\d{1,3})\\s+years?\\s+old`, 'i'),
              new RegExp(`${escapeRegex(subject.split(/\s+/)[0])}[^.!?]{0,40}?aged\\s+(\\d{1,3})`, 'i'),
              new RegExp(`${escapeRegex(subject.split(/\s+/)[0])}[^.!?]{0,30}?(\\d{1,3})\\s+years?\\s+of\\s+age`, 'i'),
            ];
            for (const re of agePatterns) {
              const m = sentence.match(re);
              if (m && !factNums.includes(m[1])) {
                pushIssue(
                  {
                    id: `age-${fact.id}-${passage.chapter.id}-${m[1]}`,
                    severity: 'contradiction',
                    title: `Age conflict for ${subject}`,
                    detail: `Canon gives ${subject}'s age as ${fact.value}, but this sentence says ${m[1]}.${fact.locked ? ' The canon fact is locked.' : ''}`,
                    chapterId: passage.chapter.id,
                    chapterTitle: passage.chapter.title,
                    factId: fact.id,
                    excerpt: sentence,
                    suggestion: 'Check whether this is an error, a deliberate lie by another character, or a change of canon. Update the chapter or the fact yourself.',
                  },
                  `age-${fact.id}-${passage.chapter.id}-${m[1]}`,
                );
                break;
              }
            }
          }
        } else {
          // generic facts: flag explicit negation of the fact's key value words
          const attrTokens = attr.split(/[^a-z0-9]+/).filter((t) => t.length > 3 && !['colour', 'color', 'date', 'with', 'that', 'this'].includes(t));
          const valueTokens = fact.value.toLowerCase().match(/[a-z0-9]+/g)?.filter((w) => w.length > 3) ?? [];
          const attrHit = attrTokens.find((t) => sentence.toLowerCase().includes(t));
          const valueHit = valueTokens.find((t) => sentence.toLowerCase().includes(t));
          if (attrHit && valueHit && /\b(?:not|never|no longer|isn't|wasn't|aren't|weren't|didn't|doesn't)\b/i.test(sentence)) {
            const negIndex = sentence.toLowerCase().search(/\b(?:not|never|no longer|isn't|wasn't|aren't|weren't|didn't|doesn't)\b/i);
            const valIndex = sentence.toLowerCase().indexOf(valueHit);
            if (Math.abs(negIndex - valIndex) < 45) {
              pushIssue(
                {
                  id: `neg-${fact.id}-${passage.chapter.id}`,
                  severity: 'warning',
                  title: `Possible conflict with canon: ${subject} — ${fact.attribute}`,
                  detail: `Canon states “${fact.value}”, but this sentence appears to negate it.`,
                  chapterId: passage.chapter.id,
                  chapterTitle: passage.chapter.title,
                  factId: fact.id,
                  excerpt: sentence,
                  suggestion: 'Read the sentence in context. If it is a character lying or a deliberate exception, ignore this flag; otherwise revise.',
                },
                `neg-${fact.id}-${passage.chapter.id}`,
              );
            }
          }
        }
      }
    }
  }

  // conflicting canon entries
  const groups = new Map<string, CanonFact[]>();
  for (const fact of activeFacts) {
    const key = `${fact.subject.trim().toLowerCase()}|${fact.attribute.trim().toLowerCase()}`;
    if (!fact.subject.trim() || !fact.attribute.trim()) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(fact);
  }
  for (const [, list] of groups) {
    if (list.length < 2) continue;
    const values = new Set(list.map((f) => f.value.trim().toLowerCase()).filter(Boolean));
    if (values.size > 1) {
      pushIssue(
        {
          id: `canon-conflict-${list.map((f) => f.id).join('-')}`,
          severity: 'contradiction',
          title: `Two canon entries disagree: ${list[0].subject} — ${list[0].attribute}`,
          detail: list.map((f) => `“${f.value}”`).join(' vs ') + '. Both are active canon facts.',
          factId: list[0].id,
          suggestion: 'Decide which value is current and mark or edit the other. Nothing is changed automatically.',
        },
        `canon-conflict-${list.map((f) => f.id).join('-')}`,
      );
    }
  }

  // structural thread checks
  for (const thread of plotThreads) {
    const setupIdx = thread.setupChapterId ? chapterIndex.get(thread.setupChapterId) : undefined;
    const payoffIdx = thread.payoffChapterId ? chapterIndex.get(thread.payoffChapterId) : undefined;
    if (setupIdx !== undefined && payoffIdx !== undefined && payoffIdx < setupIdx) {
      pushIssue(
        {
          id: `thread-order-${thread.id}`,
          severity: 'warning',
          title: `“${thread.title}” pays off before it is planted`,
          detail: 'The payoff chapter appears earlier in the manuscript than the setup chapter.',
          chapterId: thread.payoffChapterId ?? undefined,
          suggestion: 'Swap the linked chapters or reorder them in Chapter Manager.',
        },
        `thread-order-${thread.id}`,
      );
    }
    if (
      thread.status === 'open' &&
      (thread.type === 'mystery' || thread.type === 'clue' || thread.type === 'promise') &&
      setupIdx !== undefined &&
      chapterPassages.length >= 3 &&
      chapterPassages.length - 1 - setupIdx >= 3
    ) {
      const setupChapter = chapterById.get(thread.setupChapterId!);
      pushIssue(
        {
          id: `thread-aging-${thread.id}`,
          severity: 'note',
          title: `Unresolved ${thread.type} is still open: “${thread.title}”`,
          detail: `Planted in “${setupChapter?.title ?? 'an earlier chapter'}” and still without a payoff chapter after ${chapterPassages.length - 1 - setupIdx} more chapter${chapterPassages.length - 1 - setupIdx === 1 ? '' : 's'}.`,
          chapterId: thread.setupChapterId ?? undefined,
          chapterTitle: setupChapter?.title,
          suggestion: 'Not a contradiction — just a reminder. Track it in Continuity or link a payoff chapter when it lands.',
        },
        `thread-aging-${thread.id}`,
      );
    }
  }

  // timeline referential integrity
  const chapterIds = new Set(chapters.map((c) => c.id));
  for (const event of timeline) {
    if (event.chapterId && !chapterIds.has(event.chapterId)) {
      pushIssue(
        {
          id: `timeline-missing-${event.id}`,
          severity: 'warning',
          title: `Timeline event “${event.title}” links to a missing chapter`,
          detail: 'The chapter attached to this event no longer exists.',
          suggestion: 'Open Story Architect → Timeline and re-link the event.',
        },
        `timeline-missing-${event.id}`,
      );
    }
  }

  const contradictionCount = issues.filter((i) => i.severity === 'contradiction').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const summary =
    contradictionCount > 0
      ? `${contradictionCount} contradiction${contradictionCount === 1 ? '' : 's'} and ${warningCount} warning${warningCount === 1 ? '' : 's'} found. Canon was not changed.`
      : warningCount > 0
        ? `No hard contradictions — ${warningCount} warning${warningCount === 1 ? '' : 's'} worth a look.`
        : issues.length > 0
          ? `No contradictions found. ${issues.length} note${issues.length === 1 ? '' : 's'} for tracking.`
          : `No contradictions found across ${checkedFacts} canon fact${checkedFacts === 1 ? '' : 's'} and ${chapterPassages.length} chapter${chapterPassages.length === 1 ? '' : 's'}.`;

  return {
    issues,
    contradictionCount,
    warningCount,
    checkedFacts,
    checkedChapters: chapterPassages.length,
    summary,
  };
}
