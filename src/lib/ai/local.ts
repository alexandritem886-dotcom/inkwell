import type { AiAction, AiRequest, AiResult, SuggestionOperation } from '../../types';
import { countWords, hashString, splitWords } from '../text';
import {
  CLICHES,
  COMMON_MISSPELLINGS,
  countMatches,
  findCliches,
  findFilterPhrases,
  findPassive,
  proseStats,
  readabilityLabel,
  splitParagraphs,
  splitSentences,
} from './prose';

// ---------- shared helpers ----------

interface ChangeLog {
  label: string;
  count: number;
  example?: string;
}

function logChange(log: ChangeLog[], label: string, count: number, example?: string) {
  if (count <= 0) return;
  const existing = log.find((c) => c.label === label);
  if (existing) {
    existing.count += count;
    if (!existing.example && example) existing.example = example;
  } else {
    log.push({ label, count, example });
  }
}

function matchCase(source: string, replacement: string): string {
  if (!source) return replacement;
  if (source === source.toUpperCase() && source.length > 1) return replacement.toUpperCase();
  if (source[0] === source[0].toUpperCase() && source[0] !== source[0].toLowerCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

function sub(
  text: string,
  re: RegExp,
  replacer: string | ((...args: string[]) => string),
  log: ChangeLog[],
  label: string,
  example?: string,
): string {
  let count = 0;
  const out = text.replace(re, (...args: unknown[]) => {
    const match = args[0] as string;
    let next: string;
    if (typeof replacer === 'function') {
      next = replacer(...(args as string[]));
    } else {
      next = match.replace(re, replacer);
    }
    if (next !== match) count += 1;
    return next;
  });
  logChange(log, label, count, example);
  return out;
}

function cleanSpacing(text: string): string {
  return text
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([,.;:!?])/g, '$1')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n');
}

// ---------- proofreading ----------

const APOSTROPHE_FIXES: Record<string, string> = {
  dont: "don't",
  cant: "can't",
  wont: "won't",
  isnt: "isn't",
  arent: "aren't",
  wasnt: "wasn't",
  werent: "weren't",
  didnt: "didn't",
  doesnt: "doesn't",
  couldnt: "couldn't",
  wouldnt: "wouldn't",
  shouldnt: "shouldn't",
  hasnt: "hasn't",
  havent: "haven't",
  hadnt: "hadn't",
  im: "I'm",
  ive: "I've",
  youre: "you're",
  theyre: "they're",
  weve: "we've",
  youve: "you've",
  theyve: "they've",
  thats: "that's",
  whats: "what's",
  whos: "who's",
  heres: "here's",
  theres: "there's",
};

export interface ProofreadOutput {
  text: string;
  log: ChangeLog[];
  flags: string[];
  summary: string;
}

export function proofreadText(input: string): ProofreadOutput {
  const log: ChangeLog[] = [];
  const flags: string[] = [];
  let out = input.replace(/\r\n/g, '\n');

  // spacing and punctuation
  let spacingCount = 0;
  const beforeSpacing = out;
  out = out.replace(/[ \t]{2,}/g, ' ');
  out = out.replace(/[ \t]+([,.;:!?])/g, '$1');
  if (out !== beforeSpacing) {
    spacingCount = Math.max(1, (beforeSpacing.match(/[ \t]{2,}|[ \t]+[,.;:!?]/g) ?? []).length);
    logChange(log, 'Spacing', spacingCount, 'extra spaces removed');
  }
  let missingSpace = 0;
  out = out.replace(/([a-z])([,;:!?])([A-Za-z])/g, (_m, a: string, p: string, b: string) => {
    missingSpace += 1;
    return `${a}${p} ${b}`;
  });
  out = out.replace(/([a-z])([.!?])([A-Z][a-z])/g, (_m, a: string, p: string, b: string) => {
    missingSpace += 1;
    return `${a}${p} ${b}`;
  });
  logChange(log, 'Missing spaces after punctuation', missingSpace, '');

  // misspellings
  const keys = Object.keys(COMMON_MISSPELLINGS).sort((a, b) => b.length - a.length);
  const misspellRe = new RegExp(`\\b(${keys.join('|')})\\b`, 'gi');
  const misspellExamples: string[] = [];
  let misspellCount = 0;
  out = out.replace(misspellRe, (m) => {
    const fix = COMMON_MISSPELLINGS[m.toLowerCase()];
    if (!fix) return m;
    misspellCount += 1;
    if (misspellExamples.length < 4) misspellExamples.push(`${m} → ${matchCase(m, fix)}`);
    return matchCase(m, fix);
  });
  logChange(log, 'Spelling', misspellCount, misspellExamples.join(', '));

  // repeated words
  let repeated = 0;
  const repeatedExamples: string[] = [];
  out = out.replace(/\b([A-Za-z’']+)([ \t]+)\1\b/gi, (m, w: string) => {
    if (w.toLowerCase() === 'had') return m;
    repeated += 1;
    if (repeatedExamples.length < 3) repeatedExamples.push(`“${w} ${w}” → “${w}”`);
    return w;
  });
  logChange(log, 'Repeated words', repeated, repeatedExamples.join(', '));

  // could of / would of / should of
  let ofCount = 0;
  out = out.replace(/\b(could|would|should|must|might)\s+of\b/gi, (_m, w: string) => {
    ofCount += 1;
    return `${w} have`;
  });
  logChange(log, '“Could of” constructions', ofCount, 'could of → could have');

  // missing apostrophes
  const aposKeys = Object.keys(APOSTROPHE_FIXES).sort((a, b) => b.length - a.length);
  const aposRe = new RegExp(`\\b(${aposKeys.join('|')})\\b`, 'gi');
  const aposExamples: string[] = [];
  let aposCount = 0;
  out = out.replace(aposRe, (m) => {
    const fix = APOSTROPHE_FIXES[m.toLowerCase()];
    if (!fix) return m;
    aposCount += 1;
    if (aposExamples.length < 4) aposExamples.push(`${m} → ${matchCase(m, fix)}`);
    return matchCase(m, fix);
  });
  logChange(log, 'Missing apostrophes', aposCount, aposExamples.join(', '));

  // lowercase i
  let iCount = 0;
  out = out.replace(/\bi\b/g, () => {
    iCount += 1;
    return 'I';
  });
  logChange(log, 'Lowercase “i”', iCount, 'i → I');

  // capitalise sentence and paragraph starts
  let capCount = 0;
  out = out.replace(/(^|\n+|[.!?…]["'”’)\]]*\s+)([ \t]*)([a-z])/g, (m, pre: string, ws: string, ch: string) => {
    // don't capitalise after common abbreviations
    if (/[A-Z][a-z]{0,3}\.$/.test(pre.replace(/\s+$/, '')) && !/[.!?…]["'”’)\]]*$/.test(pre.trim())) return m;
    capCount += 1;
    return `${pre}${ws}${ch.toUpperCase()}`;
  });
  logChange(log, 'Sentence capitalisation', capCount, '');

  out = out.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+([,.;:!?])/g, '$1');

  // style flags that should stay authorial choices
  const lower = out.toLowerCase();
  const yourRe = /\byour\s+(?:a|an|the|going|not|welcome|right|wrong|very|so|being|getting)\b/gi;
  const yourHits = out.match(yourRe);
  if (yourHits) flags.push(`Check your / you're: ${yourHits.slice(0, 2).map((h) => `“${h}”`).join(', ')}`);
  const itsRe = /\bits\s+(?:a|an|the|been|going|not|time|clear|important|too|been)\b/gi;
  const itsHits = out.match(itsRe);
  if (itsHits) flags.push(`Check its / it's: ${itsHits.slice(0, 2).map((h) => `“${h}”`).join(', ')}`);
  const theirRe = /\btheir\s+(?:is|are|was|were|will|would|has|have)\b/gi;
  const theirHits = out.match(theirRe);
  if (theirHits) flags.push(`Check their / there / they're: ${theirHits.slice(0, 2).map((h) => `“${h}”`).join(', ')}`);
  const thenRe = /\b(?:more|less|rather|other)\s+then\b/gi;
  const thenHits = out.match(thenRe);
  if (thenHits) flags.push(`Check then / than: ${thenHits.slice(0, 2).map((h) => `“${h}”`).join(', ')}`);
  const toRe = /\bto\s+(?:much|many|late|early|far|good|bad|big|small|tired|busy)\b/gi;
  const toHits = out.match(toRe);
  if (toHits) flags.push(`Check to / too: ${toHits.slice(0, 2).map((h) => `“${h}”`).join(', ')}`);
  if (lower.includes('"')) flags.push('Straight quotation marks detected. Convert to curly quotes if that is your house style.');
  const bangRuns = out.match(/!{2,}|\?!|!\?/g);
  if (bangRuns) flags.push(`Multiple punctuation detected (${bangRuns.slice(0, 2).join(', ')}). Keep only if the voice intends it.`);
  if (/\b(?:very|really)\s+unique\b/i.test(out)) flags.push('“Very unique” is absolute — “unique” is usually enough.');

  let total = 0;
  log.forEach((l) => (total += l.count));
  const summary =
    total === 0
      ? flags.length
        ? `Proofread found no mechanical errors — ${flags.length} style item${flags.length === 1 ? '' : 's'} to check.`
        : 'Clean pass — no mechanical errors found.'
      : `Proofread suggested ${total} fix${total === 1 ? '' : 'es'} across ${log.length} categor${log.length === 1 ? 'y' : 'ies'}.`;

  return { text: out, log, flags, summary };
}

// ---------- rewriting ----------

const TIGHTEN_PHRASES: [RegExp, string][] = [
  [/\bin order to\b/gi, 'to'],
  [/\bdue to the fact that\b/gi, 'because'],
  [/\bat this point in time\b/gi, 'now'],
  [/\bin the event that\b/gi, 'if'],
  [/\ba large number of\b/gi, 'many'],
  [/\ba small number of\b/gi, 'a few'],
  [/\bin spite of the fact that\b/gi, 'although'],
  [/\bdespite the fact that\b/gi, 'although'],
  [/\bit is important to note that\b/gi, ''],
  [/\bneedless to say,?\s*/gi, ''],
  [/\beach and every\b/gi, 'every'],
  [/\bfirst and foremost\b/gi, 'first'],
  [/\bin the near future\b/gi, 'soon'],
  [/\bon a daily basis\b/gi, 'daily'],
  [/\b(has|have) the ability to\b/gi, 'can'],
  [/\bis able to\b/gi, 'can'],
  [/\bare able to\b/gi, 'can'],
  [/\bwas able to\b/gi, 'could'],
  [/\bwere able to\b/gi, 'could'],
  [/\bmake a decision\b/gi, 'decide'],
  [/\btake into consideration\b/gi, 'consider'],
  [/\bcame to the realization that\b/gi, 'realized that'],
  [/\bvery unique\b/gi, 'unique'],
  [/\bcompletely destroyed\b/gi, 'destroyed'],
  [/\bfree gift\b/gi, 'gift'],
  [/\bend result\b/gi, 'result'],
  [/\bpast history\b/gi, 'history'],
  [/\bfuture plans\b/gi, 'plans'],
  [/\bbasic fundamentals\b/gi, 'fundamentals'],
  [/\bjoin together\b/gi, 'join'],
  [/\breturn back\b/gi, 'return'],
  [/\brepeat again\b/gi, 'repeat'],
  [/\bbrief summary\b/gi, 'summary'],
  [/\bclose proximity\b/gi, 'proximity'],
  [/\badvance warning\b/gi, 'warning'],
  [/\bunexpected surprise\b/gi, 'surprise'],
  [/\bactual fact\b/gi, 'fact'],
  [/\btruly sincere\b/gi, 'sincere'],
  [/\bexactly the same\b/gi, 'the same'],
  [/\bin my personal opinion,?\s*/gi, ''],
  [/\bfor all intents and purposes\b/gi, 'in effect'],
  [/\bin the not too distant future\b/gi, 'soon'],
  [/\b(it|he|she|they|this|that) was (?:clear|obvious) that\b/gi, '$1'],
];

const INTENSIFIER_RE = /\b(very|really|quite|rather|somewhat|extremely|incredibly|totally|completely|absolutely|actually|basically|literally|simply|definitely|truly|honestly)\s+/gi;

const STRONG_ADJECTIVES: [RegExp, string][] = [
  [/\bvery angry\b/gi, 'furious'],
  [/\bvery tired\b/gi, 'exhausted'],
  [/\bvery happy\b/gi, 'elated'],
  [/\bvery sad\b/gi, 'desolate'],
  [/\bvery (?:scared|afraid)\b/gi, 'terrified'],
  [/\bvery hungry\b/gi, 'ravenous'],
  [/\bvery cold\b/gi, 'freezing'],
  [/\bvery hot\b/gi, 'scorching'],
  [/\bvery (?:big|large)\b/gi, 'enormous'],
  [/\bvery small\b/gi, 'tiny'],
  [/\bvery good\b/gi, 'excellent'],
  [/\bvery bad\b/gi, 'terrible'],
  [/\bvery beautiful\b/gi, 'stunning'],
  [/\bvery quiet\b/gi, 'silent'],
  [/\bvery loud\b/gi, 'deafening'],
  [/\bvery old\b/gi, 'ancient'],
  [/\bvery smart\b/gi, 'brilliant'],
  [/\bvery fast\b/gi, 'rapid'],
  [/\bvery slow\b/gi, 'sluggish'],
  [/\bvery clean\b/gi, 'spotless'],
  [/\bvery dirty\b/gi, 'filthy'],
  [/\bvery surprised\b/gi, 'astonished'],
  [/\bvery interesting\b/gi, 'fascinating'],
  [/\bvery important\b/gi, 'crucial'],
  [/\bvery difficult\b/gi, 'arduous'],
  [/\bvery easy\b/gi, 'simple'],
  [/\bvery dark\b/gi, 'pitch-black'],
  [/\bvery bright\b/gi, 'blinding'],
  [/\bvery weak\b/gi, 'frail'],
  [/\bvery strong\b/gi, 'powerful'],
  [/\bvery worried\b/gi, 'anxious'],
  [/\bvery nervous\b/gi, 'jittery'],
  [/\bvery excited\b/gi, 'thrilled'],
  [/\bvery sure\b/gi, 'certain'],
  [/\bvery clear\b/gi, 'obvious'],
  [/\bvery strange\b/gi, 'bizarre'],
  [/\bvery funny\b/gi, 'hilarious'],
];

const VIVID_VERBS: [RegExp, string][] = [
  [/\bwalked slowly\b/gi, 'trudged'],
  [/\b(?:ran|walked) quickly\b/gi, 'hurried'],
  [/\bran fast\b/gi, 'sprinted'],
  [/\bsaid quietly\b/gi, 'whispered'],
  [/\bsaid loudly\b/gi, 'shouted'],
  [/\blooked quickly\b/gi, 'glanced'],
  [/\bheld tightly\b/gi, 'clutched'],
  [/\bheld on tightly\b/gi, 'gripped'],
  [/\bsat down heavily\b/gi, 'slumped'],
  [/\btouched gently\b/gi, 'brushed'],
  [/\bcried loudly\b/gi, 'wailed'],
  [/\bwalked heavily\b/gi, 'plodded'],
  [/\bmoved slowly\b/gi, 'crept'],
  [/\bclosed quietly\b/gi, 'eased shut'],
];

const PAST_FROM_ING: Record<string, string> = {
  walking: 'walked',
  running: 'ran',
  looking: 'looked',
  watching: 'watched',
  holding: 'held',
  standing: 'stood',
  sitting: 'sat',
  waiting: 'waited',
  thinking: 'thought',
  trying: 'tried',
  turning: 'turned',
  moving: 'moved',
  talking: 'talked',
  smiling: 'smiled',
  staring: 'stared',
  shaking: 'shook',
  breathing: 'breathed',
  wearing: 'wore',
  carrying: 'carried',
  heading: 'headed',
  leaving: 'left',
  coming: 'came',
  going: 'went',
  reaching: 'reached',
  climbing: 'climbed',
  crossing: 'crossed',
  following: 'followed',
  pulling: 'pulled',
  pushing: 'pushed',
  opening: 'opened',
  closing: 'closed',
  writing: 'wrote',
  reading: 'read',
  listening: 'listened',
  beginning: 'began',
  starting: 'started',
};

const STOCK_GESTURES: [RegExp, string][] = [
  [/\bnodded (?:her|his|their) head\b/gi, 'nodded'],
  [/\bshrugged (?:her|his|their) shoulders\b/gi, 'shrugged'],
  [/\breached out (?:her|his|their) hand\b/gi, 'reached out'],
  [/\bturned around\b/gi, 'turned'],
  [/\bsat down\b/gi, 'sat'],
  [/\bstood up\b/gi, 'stood'],
  [/\bthought to (?:herself|himself|themselves)\b/gi, 'thought'],
  [/\bwhispered quietly\b/gi, 'whispered'],
  [/\bshouted loudly\b/gi, 'shouted'],
];

const CONTRACTIONS: [RegExp, string][] = [
  [/\bdo not\b/gi, "don't"],
  [/\bdoes not\b/gi, "doesn't"],
  [/\bdid not\b/gi, "didn't"],
  [/\bis not\b/gi, "isn't"],
  [/\bare not\b/gi, "aren't"],
  [/\bwas not\b/gi, "wasn't"],
  [/\bwere not\b/gi, "weren't"],
  [/\bcannot\b/gi, "can't"],
  [/\bcan not\b/gi, "can't"],
  [/\bcould not\b/gi, "couldn't"],
  [/\bwould not\b/gi, "wouldn't"],
  [/\bshould not\b/gi, "shouldn't"],
  [/\bhave not\b/gi, "haven't"],
  [/\bhas not\b/gi, "hasn't"],
  [/\bhad not\b/gi, "hadn't"],
  [/\bwill not\b/gi, "won't"],
  [/\bI am\b/g, "I'm"],
  [/\bI have\b/g, "I've"],
  [/\bI will\b/g, "I'll"],
  [/\byou are\b/gi, "you're"],
  [/\bwe are\b/gi, "we're"],
  [/\bthey are\b/gi, "they're"],
  [/\bit is\b/gi, "it's"],
  [/\bthat is\b/gi, "that's"],
  [/\bthere is\b/gi, "there's"],
  [/\bwhat is\b/gi, "what's"],
  [/\bhe is\b/gi, "he's"],
  [/\bshe is\b/gi, "she's"],
  [/\blet us\b/gi, "let's"],
];

const EXPANSIONS: [RegExp, string][] = [
  [/\bI am\b/g, 'I am'],
  [/\bdo not\b/gi, 'do not'],
  [/\bdoes not\b/gi, 'does not'],
  [/\bdid not\b/gi, 'did not'],
  [/\bis not\b/gi, 'is not'],
  [/\bare not\b/gi, 'are not'],
  [/\bwas not\b/gi, 'was not'],
  [/\bwere not\b/gi, 'were not'],
  [/\bcannot\b/gi, 'cannot'],
  [/\bcan't\b/gi, 'cannot'],
  [/\bcouldn't\b/gi, 'could not'],
  [/\bwouldn't\b/gi, 'would not'],
  [/\bshouldn't\b/gi, 'should not'],
  [/\bdon't\b/gi, 'do not'],
  [/\bdoesn't\b/gi, 'does not'],
  [/\bdidn't\b/gi, 'did not'],
  [/\bisn't\b/gi, 'is not'],
  [/\baren't\b/gi, 'are not'],
  [/\bwasn't\b/gi, 'was not'],
  [/\bweren't\b/gi, 'were not'],
  [/\bhaven't\b/gi, 'have not'],
  [/\bhasn't\b/gi, 'has not'],
  [/\bhadn't\b/gi, 'had not'],
  [/\bwon't\b/gi, 'will not'],
  [/\bI'm\b/g, 'I am'],
  [/\bI've\b/g, 'I have'],
  [/\bI'll\b/g, 'I will'],
  [/\byou're\b/gi, 'you are'],
  [/\bwe're\b/gi, 'we are'],
  [/\bthey're\b/gi, 'they are'],
  [/\bit's\b/gi, 'it is'],
  [/\bthat's\b/gi, 'that is'],
  [/\bthere's\b/gi, 'there is'],
  [/\bwhat's\b/gi, 'what is'],
  [/\bhe's\b/gi, 'he is'],
  [/\bshe's\b/gi, 'she is'],
  [/\blet's\b/gi, 'let us'],
];

function applyList(
  text: string,
  list: [RegExp, string][],
  log: ChangeLog[],
  label: string,
): string {
  let out = text;
  let total = 0;
  const examples: string[] = [];
  for (const [re, replacement] of list) {
    out = out.replace(re, (m, ...rest) => {
      let next = replacement;
      if (typeof replacement === 'string' && replacement.includes('$')) {
        next = m.replace(re, replacement);
      }
      next = matchCase(m, next);
      if (next !== m) {
        total += 1;
        if (examples.length < 3) examples.push(`${m} → ${next}`);
      }
      return next;
    });
  }
  logChange(log, label, total, examples.join(', '));
  return out;
}

function removeIntensifiers(text: string, log: ChangeLog[], label = 'Intensifiers trimmed'): string {
  let count = 0;
  const examples: string[] = [];
  const out = text.replace(INTENSIFIER_RE, (m, word: string) => {
    count += 1;
    if (examples.length < 3) examples.push(`“${word}”`);
    return '';
  });
  logChange(log, label, count, examples.join(', '));
  return out;
}

function splitVeryLongSentences(text: string, log: ChangeLog[], maxWords = 32): string {
  let count = 0;
  const out = text.replace(/([^.!?…\n]+[.!?…]+["'”’)]*)/g, (sentence) => {
    const words = splitWords(sentence).length;
    if (words <= maxWords) return sentence;
    const conjunctions = [', and ', ', but ', ', so ', ', yet '];
    let bestIndex = -1;
    let bestConj = '';
    let bestDistance = Infinity;
    for (const conj of conjunctions) {
      let idx = sentence.indexOf(conj);
      while (idx !== -1) {
        const beforeWords = splitWords(sentence.slice(0, idx)).length;
        const dist = Math.abs(beforeWords - words / 2);
        if (beforeWords >= 6 && words - beforeWords >= 6 && dist < bestDistance) {
          bestDistance = dist;
          bestIndex = idx;
          bestConj = conj;
        }
        idx = sentence.indexOf(conj, idx + 1);
      }
    }
    if (bestIndex === -1) return sentence;
    const lead = sentence.slice(0, bestIndex).trimEnd();
    let tail = sentence.slice(bestIndex + bestConj.length);
    const connector = bestConj.trim().replace(',', '');
    const firstTail = tail.charAt(0).toUpperCase() + tail.slice(1);
    count += 1;
    return `${lead}${/[.!?…]["'”’)\]]*$/.test(lead) ? '' : '.'} ${connector.charAt(0).toUpperCase() + connector.slice(1)} ${firstTail}${sentence.slice(-1) === bestConj.trim().slice(-1) ? '' : ''}`;
  });
  logChange(log, 'Long sentences split', count, '');
  return out;
}

function applyClicheReplacements(text: string, log: ChangeLog[]): string {
  let out = text;
  let count = 0;
  const examples: string[] = [];
  for (const c of CLICHES) {
    if (!c.replace) continue;
    let source = c.source;
    let replacement = c.replace;
    if (source.includes('relief')) {
      source = '(?:a )?wave of relief washed over (him|her|them|me)';
      replacement = 'relief flooded through $1';
    }
    const re = new RegExp(`\\b(?:${source})\\b`, 'gi');
    out = out.replace(re, (m) => {
      let next = replacement.includes('$1') ? m.replace(re, replacement) : replacement;
      next = matchCase(m, next);
      if (next !== m) {
        count += 1;
        if (examples.length < 3) examples.push(`${m} → ${next}`);
      }
      return next;
    });
  }
  logChange(log, 'Clichés refreshed', count, examples.join(', '));
  return out;
}

function simplifyIngProgressives(text: string, log: ChangeLog[]): string {
  let count = 0;
  const out = text.replace(/\b(was|were)\s+([a-z]+ing)\b/gi, (m, aux: string, ing: string) => {
    const past = PAST_FROM_ING[ing.toLowerCase()];
    if (!past) return m;
    count += 1;
    return past;
  });
  logChange(log, 'Progressive verbs made direct', count, 'was walking → walked');
  return out;
}

function simplifyBeganTo(text: string, log: ChangeLog[]): string {
  let count = 0;
  const out = text.replace(/\b(began|started) to ([a-z]+)\b/gi, (m, _aux: string, verb: string) => {
    const ing = `${verb.toLowerCase()}ing`;
    const past = PAST_FROM_ING[ing];
    if (!past) return m;
    count += 1;
    return past;
  });
  logChange(log, '“Began to” phrases tightened', count, 'began to walk → walked');
  return out;
}

function removeThatAfterVerb(text: string, log: ChangeLog[]): string {
  let count = 0;
  const out = text.replace(/\b(said|says|thought|knew|felt|believed|hoped|realized|realised|noticed|admitted|agreed|promised)\s+that\b/gi, (_m, verb: string) => {
    count += 1;
    return verb;
  });
  logChange(log, 'Unnecessary “that” removed', count, 'said that → said');
  return out;
}

export interface RewriteOutput {
  text: string;
  log: ChangeLog[];
  notes: string[];
  summary: string;
  style: string;
}

export const REWRITE_STYLES: { id: string; label: string }[] = [
  { id: 'clearer', label: 'Clearer' },
  { id: 'vivid', label: 'More vivid' },
  { id: 'concise', label: 'More concise' },
  { id: 'elegant', label: 'More elegant' },
  { id: 'formal', label: 'More formal' },
  { id: 'casual', label: 'More casual' },
];

export function rewriteText(input: string, styleId = 'improve'): RewriteOutput {
  const log: ChangeLog[] = [];
  const style = REWRITE_STYLES.find((s) => s.id === styleId);
  const styleLabel = style?.label ?? (styleId === 'improve' ? 'Polished' : styleId === 'trim' ? 'Trimmed' : 'Rewritten');
  let out = proofreadText(input).text;

  const tighten = () => {
    out = applyList(out, TIGHTEN_PHRASES, log, 'Wordy phrases tightened');
  };
  const vivid = () => {
    out = applyList(out, STRONG_ADJECTIVES, log, 'Weak intensifiers replaced');
    out = applyList(out, VIVID_VERBS, log, 'Verbs sharpened');
    out = applyClicheReplacements(out, log);
  };
  const clarity = () => {
    out = simplifyBeganTo(out, log);
    out = simplifyIngProgressives(out, log);
    out = removeThatAfterVerb(out, log);
    out = applyList(out, STOCK_GESTURES, log, 'Stock gestures trimmed');
  };
  const trim = () => {
    tighten();
    out = removeIntensifiers(out, log);
  };

  let mode = styleId;
  if (mode === 'improve') {
    trim();
    clarity();
    vivid();
    out = splitVeryLongSentences(out, log, 34);
    mode = 'elegant';
  } else if (mode === 'elegant') {
    trim();
    clarity();
    vivid();
    out = splitVeryLongSentences(out, log, 32);
  } else if (mode === 'clearer') {
    tighten();
    clarity();
    out = splitVeryLongSentences(out, log, 30);
  } else if (mode === 'vivid') {
    vivid();
    out = removeIntensifiers(out, log);
  } else if (mode === 'concise' || mode === 'shorten') {
    trim();
    out = applyList(out, STOCK_GESTURES, log, 'Stock gestures trimmed');
    out = applyList(out, CONTRACTIONS, log, 'Contractions used');
  } else if (mode === 'formal') {
    out = applyList(out, EXPANSIONS, log, 'Contractions expanded');
    out = applyList(out, TIGHTEN_PHRASES, log, 'Wordy phrases tightened');
  } else if (mode === 'casual') {
    out = applyList(out, CONTRACTIONS, log, 'Contractions used');
    out = applyList(out, STOCK_GESTURES, log, 'Stock gestures trimmed');
  } else if (mode === 'trim') {
    trim();
    out = applyClicheReplacements(out, log);
  } else {
    trim();
    clarity();
    vivid();
    out = splitVeryLongSentences(out, log, 34);
  }

  out = cleanSpacing(out).trim();
  const before = countWords(input);
  const after = countWords(out);
  const notes = log.map((l) => `${l.label}: ${l.count}${l.example ? ` — ${l.example}` : ''}`);
  if (!notes.length) {
    notes.push('No mechanical changes were needed. Try a different style or add an instruction for a more interpretive pass.');
  }
  const delta = after - before;
  const summary = `Local ${styleLabel.toLowerCase()} pass — ${log.reduce((s, l) => s + l.count, 0)} edits${delta !== 0 ? `, ${delta > 0 ? '+' : ''}${delta} words` : ''}.`;
  return { text: out, log, notes, summary, style: mode };
}

export function shortenText(input: string): RewriteOutput {
  return rewriteText(input, 'concise');
}

// ---------- expansion (offline) ----------

const SETTING_BANKS: { re: RegExp; lines: string[] }[] = [
  {
    re: /\b(rain|raining|drizzle|downpour|storm)\b/i,
    lines: [
      'Rain stitched the silence, steady and cold.',
      'Drops ticked against every hard surface like a clock running down.',
    ],
  },
  {
    re: /\b(tide|sea|waves?|harbou?r|ocean|bay|water|cove)\b/i,
    lines: [
      'The tide breathed against the stone, slow and deliberate.',
      'Water knocked softly beneath the boards, patient as a second heartbeat.',
    ],
  },
  {
    re: /\b(lamp|lantern|light|candle|fire|flame|hearth|glow)\b/i,
    lines: [
      'The flame guttered, throwing restless shadows across the walls.',
      'Warm light pooled on the nearest surfaces and left the corners dark.',
    ],
  },
  {
    re: /\b(wind|gust|breeze|gale)\b/i,
    lines: [
      'Wind worried at the shutters, probing every gap.',
      'A draught slipped under the door and found the back of the neck.',
    ],
  },
  {
    re: /\b(fog|mist|haze)\b/i,
    lines: [
      'Fog pressed close, softening every edge until the world felt smaller.',
      'The air tasted of wet iron and distance.',
    ],
  },
  {
    re: /\b(night|dark|darkness|midnight|moon)\b/i,
    lines: [
      'Night gathered in the corners, thick and patient.',
      'Somewhere in the dark, a floorboard settled with a sound like a held breath.',
    ],
  },
  {
    re: /\b(dawn|morning|sunrise|sunlight|sun)\b/i,
    lines: [
      'Dawn bled grey through the shutters, thin and unconvincing.',
      'Dust turned slowly in the first pale light.',
    ],
  },
  {
    re: /\b(forest|wood|woods|trees?|garden)\b/i,
    lines: [
      'Branches clicked overhead, and something small hurried through the leaves.',
      'The air smelled of pine sap, wet earth, and things growing in the dark.',
    ],
  },
  {
    re: /\b(door|gate|threshold|hallway|corridor)\b/i,
    lines: [
      'The door groaned on its hinges, then gave a small click as it settled.',
      'A thin line of cold air traced the gap beneath the door.',
    ],
  },
  {
    re: /\b(kitchen|bread|soup|tea|coffee|cooking|meal|inn|tavern)\b/i,
    lines: [
      'Steam fogged the nearest window and carried the smell of woodsmoke and warm bread.',
      'Spoons clicked against chipped cups, small ordinary sounds in the quiet.',
    ],
  },
  {
    re: /\b(market|street|town|city|village|crowd)\b/i,
    lines: [
      'Voices rose and fell beyond the glass, broken by footsteps and the clatter of cart wheels.',
      'The street smelled of rain on hot stone and frying oil.',
    ],
  },
  {
    re: /\b(snow|frost|ice|winter)\b/i,
    lines: [
      'Snow muffled the world to a hush, softening every footstep.',
      'Cold bit through cloth and settled in the bones.',
    ],
  },
  {
    re: /\b(ship|boat|deck|sail|hull|lighthouse)\b/i,
    lines: [
      'Timber creaked as the hull leaned into the swell.',
      'Rope slapped against the mast, rhythmic as a pulse.',
    ],
  },
  {
    re: /\b(letter|book|journal|notebook|page|map|chart|compass)\b/i,
    lines: [
      'The paper felt dry and brittle under the fingers, as if it had been waiting a long time.',
      'A faint smell of dust and old ink rose from the page.',
    ],
  },
];

const EMOTION_BANKS: { re: RegExp; line: string }[] = [
  { re: /\b(afraid|fear|terrified|scared|panic|dread)\b/i, line: 'Breath came shallow. The pulse jumped in the throat.' },
  { re: /\b(angry|anger|furious|rage|irritated)\b/i, line: 'Heat climbed the neck and set the jaw tight.' },
  { re: /\b(sad|grief|sorrow|mourned|wept|cried|loss)\b/i, line: 'The throat ached, and the room seemed suddenly too large.' },
  { re: /\b(relief|relieved)\b/i, line: 'The shoulders dropped; breath came out slow and shaky.' },
  { re: /\b(nervous|uneasy|anxious|jittery|worried)\b/i, line: 'Fingers found the hem of a sleeve and worried it.' },
  { re: /\b(tired|exhausted|weary)\b/i, line: 'The limbs felt weighted with wet sand.' },
  { re: /\b(happy|joy|delight|glad|laugh)\b/i, line: 'The chest loosened, lightness rising like wind.' },
  { re: /\b(loved|love|tender|affection)\b/i, line: 'The face warmed; the room seemed to tilt toward the light.' },
  { re: /\b(lonely|alone|isolated|solitude)\b/i, line: 'The silence took on an edge.' },
];

const GENERIC_EXPANSIONS = [
  'The moment stretched, every small sound suddenly distinct.',
  'A pause settled, full of things left unsaid.',
  'Something shifted in the air, subtle as a change in light.',
  'The next breath felt deliberate, as if the room were waiting for it.',
];

export interface TransformOutput {
  text: string;
  notes: string[];
  summary: string;
}

export function expandText(input: string): TransformOutput {
  const paragraphs = splitParagraphs(input);
  const notes: string[] = [];
  let additions = 0;
  const usedLines = new Set<string>();
  const wantsDialogue = /\bdialogue|conversation|voice\b/i.test(input);
  const maxAdditions = 4;

  const expanded = paragraphs.map((para, idx) => {
    if (additions >= maxAdditions) return para;
    const extra: string[] = [];
    const setting = SETTING_BANKS.find((b) => b.re.test(para));
    if (setting) {
      const line = setting.lines.find((l) => !usedLines.has(l) && !para.includes(l));
      if (line) {
        usedLines.add(line);
        extra.push(line);
      }
    }
    if (additions + extra.length < maxAdditions) {
      const emotion = EMOTION_BANKS.find((b) => b.re.test(para));
      if (emotion && !para.includes(emotion.line)) {
        usedLines.add(emotion.line);
        extra.push(emotion.line);
      }
    }
    if (!extra.length && paragraphs.length === 1 && idx === 0) {
      const seed = GENERIC_EXPANSIONS[hashString(para) % GENERIC_EXPANSIONS.length];
      if (!para.includes(seed)) extra.push(seed);
    }
    if (!extra.length) return para;
    additions += extra.length;
    return `${para} ${extra.join(' ')}`;
  });

  if (additions === 0) {
    const last = expanded.length - 1;
    if (last >= 0) {
      const seed = GENERIC_EXPANSIONS[hashString(input) % GENERIC_EXPANSIONS.length];
      expanded[last] = `${expanded[last]} ${seed}`;
      additions = 1;
    }
  }

  notes.push(
    `Offline expansion added ${additions} sentence${additions === 1 ? '' : 's'} drawn from detected setting, object and emotional cues in your text.`,
  );
  notes.push('Every added line is a proposal. Check it against character knowledge, point of view, and tone before applying.');
  if (wantsDialogue) {
    notes.push('Dialogue cue noticed: consider replacing one descriptive line with a short exchange that reveals the same tension.');
  }
  const text = expanded.join('\n\n');
  return {
    text,
    notes,
    summary: `Expanded draft — ${countWords(input)} → ${countWords(text)} words.`,
  };
}

// ---------- continuation seeds (offline) ----------

export function continuationSeeds(input: string, form = 'Novel', genre = ''): TransformOutput {
  const trimmed = input.trim();
  const lastSentence = splitSentences(trimmed).slice(-1)[0] ?? '';
  const lastPara = splitParagraphs(trimmed).slice(-1)[0] ?? '';
  const isNonFiction = /essay|memoir|poetry|nonfiction|non-fiction|other/i.test(form);
  const setting = SETTING_BANKS.find((b) => b.re.test(lastPara));
  const emotion = EMOTION_BANKS.find((b) => b.re.test(lastPara));
  const endsInDialogue = /[”"]\s*$/.test(lastSentence) || /[.!?…]+["'”’)]*$/.test(lastSentence) && /[“"]/.test(lastSentence);

  const seeds: string[] = [];
  if (isNonFiction) {
    seeds.push(
      `The consequence did not end there. ${genre ? `In ${genre.toLowerCase()}, ` : ''}the next step is to ask who benefits when this pattern is mistaken for ordinary.`,
    );
    seeds.push(
      'It would be easy to mistake this for a small matter. The evidence points elsewhere: the pattern repeats wherever the pressure is applied, and it leaves the same quiet cost behind.',
    );
    seeds.push(
      'What follows is a quieter problem — the kind that survives because it is easier to live with than to name.',
    );
  } else {
    if (endsInDialogue) {
      seeds.push(
        `The words hung there. A chair leg scraped against the floor; someone let out a breath they had been holding too long. “${genre.toLowerCase().includes('romance') ? 'Tell me the truth.' : 'And you believed them?'}”`,
      );
    } else if (setting) {
      seeds.push(`${setting.lines[1] ?? setting.lines[0]} This time, the sound did not fade.`);
    } else {
      seeds.push(
        'A sound broke the stillness — small, deliberate, and entirely wrong for an empty room. Then it came again, closer.',
      );
    }
    if (emotion) {
      seeds.push(`${emotion.line} There was a choice coming; it could be felt in the room like a change in pressure.`);
    } else {
      seeds.push(
        'The body understood before the mind did: something had shifted, and it could not be shifted back without a cost.',
      );
    }
    seeds.push(
      'Then a voice, low and unhurried, from somewhere just out of sight: “You took your time.”',
    );
  }

  const text = seeds.map((s, i) => `${i + 1}. ${s}`).join('\n\n');
  return {
    text,
    notes: [
      'Offline mode offers three continuation seeds instead of finished prose, so the story stays yours.',
      'Pick one direction, rewrite it in your own voice, or connect a free cloud model for a full continuation.',
      `Last cue detected: ${emotion ? 'emotional temperature' : setting ? 'setting detail' : endsInDialogue ? 'dialogue' : 'open moment'}.`,
    ],
    summary: 'Three continuation seeds, ready to adapt.',
  };
}

// ---------- brainstorm ----------

interface ContextBits {
  project: string;
  genre: string;
  form: string;
  synopsis: string;
  characters: string[];
  threads: string[];
  chapter: string;
}

function parseContext(context: string): ContextBits {
  const pick = (label: string) => {
    const m = context.match(new RegExp(`^${label}:\\s*(.+)$`, 'm'));
    return m ? m[1].trim() : '';
  };
  const charsRaw = pick('Characters');
  const threadsRaw = pick('Open threads');
  const characters = charsRaw
    ? charsRaw
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => s.replace(/\s*\([^)]*\)\s*/g, '').trim())
        .filter((s) => s && s.toLowerCase() !== 'none yet')
    : [];
  const threads = threadsRaw
    ? threadsRaw
        .split(';')
        .map((s) => s.trim().replace(/^["“]|["”]$/g, ''))
        .filter((s) => s && s.toLowerCase() !== 'none yet')
    : [];
  return {
    project: pick('Project') || 'this project',
    genre: pick('Genre') || '',
    form: pick('Form') || 'Novel',
    synopsis: pick('Synopsis') || '',
    characters,
    threads,
    chapter: pick('Chapter') || '',
  };
}

export function brainstormLocal(request: AiRequest): { ideas: string[]; summary: string } {
  const ctx = parseContext(request.context);
  const protag = ctx.characters[0] ?? 'your protagonist';
  const other = ctx.characters[1] ?? 'someone they trust';
  const third = ctx.characters[2] ?? 'the person with the most to lose';
  const thread = ctx.threads[0] ?? 'the central question';
  const thread2 = ctx.threads[1] ?? 'the hidden cost';
  const genre = ctx.genre.toLowerCase();
  const form = ctx.form.toLowerCase();
  const ideas: string[] = [];

  if (/essay|memoir|poetry/.test(form)) {
    ideas.push(
      `Counterargument: steelman the strongest objection to your central claim, then answer it in one calm paragraph.`,
      `Scene from the other side: retell the pivotal moment from the perspective of someone who disagrees with you.`,
      `The detail that doesn't fit: name one fact that complicates your thesis and follow where it leads.`,
      `Turning point: what did you believe before writing this, and what changed? Make that shift visible on the page.`,
      `Concrete image: replace one abstract claim with a single observed moment that carries the same idea.`,
      `Question chain: list three questions a curious reader would ask next, and answer the hardest one.`,
      `Structural experiment: try opening with the ending insight, then earn it backwards.`,
    );
  } else {
    ideas.push(
      `Pressure: give ${protag} twenty-four hours to act on “${thread}” before the choice is taken away.`,
      `Reversal: the clue everyone trusts is the one planted to mislead ${protag}.`,
      `Secret: ${other} knew about “${thread2}” before it happened and said nothing.`,
      `Cost: make the answer to “${thread}” directly threaten what ${protag} wants most.`,
      `Scene seed: a witness offers help — then asks for something that cannot be given.`,
      `Contradiction: let ${protag} win the argument and lose the room.`,
      `Midpoint jolt: a second, older version of the clue appears, with one detail changed.`,
      `Ending test: what would ${protag} have to believe at the start for the ending to hurt?`,
    );
    let genreIdea: string;
    if (/mystery/.test(genre)) {
      genreIdea = `Fair-play twist: the least-noticed clue from the opening should be the one that breaks the case.`;
    } else if (/romance/.test(genre)) {
      genreIdea = `Romantic pressure: force ${protag} and ${other} to cooperate on a task that requires the honesty they have been avoiding.`;
    } else if (/thriller|suspense/.test(genre)) {
      genreIdea = `Ticking clock: make the deadline external and visible — a tide, a train, a message with a time on it.`;
    } else if (/fantasy/.test(genre)) {
      genreIdea = `Rule with a price: every use of the magic should cost ${protag} something needed for the finale.`;
    } else if (/science fiction|sci-fi/.test(genre)) {
      genreIdea = `Human cost: show one ordinary person paying for the big idea in a small, concrete way.`;
    } else {
      genreIdea = `Raise the stakes: let ${third} make a reasonable choice that makes everything harder for ${protag}.`;
    }
    ideas.push(genreIdea);
  }

  if (request.text.trim()) {
    const excerptText = request.text.trim().replace(/\s+/g, ' ').slice(0, 70);
    ideas.push(`Image anchor: use “${excerptText}…” as a repeated motif, and change its meaning at the climax.`);
  }
  if (request.instruction.trim()) {
    ideas.push(`Your brief: “${request.instruction.trim()}” — try answering it as a one-line scene prompt, then write the scene that proves it.`);
  }
  return {
    ideas,
    summary: `Brainstormed ${ideas.length} directions for “${ctx.project}”.`,
  };
}

// ---------- analyse & critique ----------

export function analyzeLocal(input: string): TransformOutput {
  const s = proseStats(input);
  const dialoguePct = Math.round(s.dialogueRatio * 100);
  const adverbPct = (s.adverbRatio * 100).toFixed(1);
  const voice = s.firstPerson >= s.thirdPerson ? 'first-person' : 'third-person';
  const tense = s.pastTense >= s.presentTense ? 'past' : 'present';
  const notes: string[] = [];
  notes.push(`Overview: ${s.words} words · ${s.sentences} sentences · ${s.paragraphs} paragraphs.`);
  notes.push(
    `Readability: Flesch ${Math.round(s.readability)} (${s.readabilityLabel}); average sentence ${s.avgSentence.toFixed(1)} words.`,
  );
  notes.push(
    `Rhythm: ${s.longSentences} long sentence${s.longSentences === 1 ? '' : 's'} (>28 words), ${s.veryLongSentences} very long (>38), ${s.shortSentences} short (<6).`,
  );
  notes.push(`Voice: reads as ${voice}; verb endings suggest predominantly ${tense} tense.`);
  notes.push(
    `Dialogue: ${s.dialogueLines} quoted passage${s.dialogueLines === 1 ? '' : 's'}, about ${dialoguePct}% of the text.`,
  );
  notes.push(
    `Sensory detail: ${s.sensory.per100.toFixed(1)} per 100 words — sight ${s.sensory.sight}, sound ${s.sensory.sound}, smell ${s.sensory.smell}, taste ${s.sensory.taste}, touch ${s.sensory.touch}.`,
  );
  notes.push(
    `Sentence habits: adverbs ${adverbPct}% of words (${s.adverbs}); filter phrases ${s.filterPhrases.reduce((n, f) => n + f.count, 0)}; possible passive constructions ${s.passive.length}.`,
  );
  if (s.repeatedWords.length) {
    notes.push(`Repeated content words: ${s.repeatedWords.map((r) => `“${r.word}” ×${r.count}`).join(', ')}.`);
  }
  if (s.cliches.length) {
    notes.push(`Stock phrases: ${s.cliches.slice(0, 4).map((c) => c.name).join('; ')}.`);
  }
  return {
    text: '',
    notes,
    summary: `${s.words} words · Flesch ${Math.round(s.readability)} (${s.readabilityLabel}) · ${s.sentences} sentences.`,
  };
}

export function critiqueLocal(input: string): TransformOutput {
  const s = proseStats(input);
  const strengths: string[] = [];
  const priorities: string[] = [];
  const lengths = s.sentenceLengths;
  const variance = lengths.length
    ? Math.sqrt(lengths.reduce((sum, n) => sum + (n - s.avgSentence) ** 2, 0) / lengths.length)
    : 0;
  const filterTotal = s.filterPhrases.reduce((n, f) => n + f.count, 0);
  const per300Passive = s.words ? (s.passive.length / s.words) * 300 : 0;
  const adverbPct = s.adverbRatio * 100;

  if (s.avgSentence >= 9 && s.avgSentence <= 22) {
    strengths.push(`Sentence length sits in a comfortable range (average ${s.avgSentence.toFixed(1)} words).`);
  }
  if (variance >= 5) {
    strengths.push(`Sentence lengths vary well (swing of about ${variance.toFixed(0)} words), which gives the prose a natural pulse.`);
  }
  if (s.dialogueRatio >= 0.15 && s.dialogueRatio <= 0.55) {
    strengths.push(`Dialogue carries about ${Math.round(s.dialogueRatio * 100)}% of the passage — enough to break up narration without taking over.`);
  }
  if (s.sensory.per100 >= 2.5) {
    strengths.push(`Concrete sensory detail is present (${s.sensory.per100.toFixed(1)} images per 100 words; ${s.sensory.dominant ?? 'mixed'} strongest).`);
  }
  if (!s.cliches.length) {
    strengths.push('No tired stock phrases turned up — the imagery feels chosen rather than borrowed.');
  }
  if (!strengths.length) {
    strengths.push('The core idea is on the page; the most useful work now is at sentence and scene level.');
  }

  if (s.veryLongSentences > 0) {
    priorities.push(
      `${s.veryLongSentences} sentence${s.veryLongSentences === 1 ? '' : 's'} run past 38 words. Split the one carrying the least information and let the key image land in a short sentence.`,
    );
  } else if (s.avgSentence > 24) {
    priorities.push(`Sentences average ${s.avgSentence.toFixed(1)} words, which can feel dense. Break two or three at natural pauses.`);
  }
  if (s.avgSentence < 9 && s.words > 150) {
    priorities.push(`Sentences average only ${s.avgSentence.toFixed(1)} words. Combine a few so quieter moments can breathe.`);
  }
  if (adverbPct > 3.5) {
    priorities.push(`Adverbs make up ${adverbPct.toFixed(1)}% of the text (${s.adverbs}). Replace the weakest “-ly” modifier with a more exact verb.`);
  }
  if (filterTotal >= 3) {
    const top = [...s.filterPhrases].sort((a, b) => b.count - a.count).slice(0, 3).map((f) => `“${f.phrase}” ×${f.count}`);
    priorities.push(`Filter phrases keep the reader at a distance (${top.join(', ')}). Let the moment happen directly where you can.`);
  }
  if (s.passive.length && (s.passive.length >= 3 || per300Passive > 2.5)) {
    priorities.push(`Possible passive constructions: ${s.passive.slice(0, 3).map((p) => `“${p}”`).join(', ')}. Keep them where the receiver matters; activate the rest.`);
  }
  if (s.cliches.length) {
    priorities.push(`Refresh stock phrasing: ${s.cliches.slice(0, 4).map((c) => c.name).join('; ')}. Try a concrete detail specific to this character or place.`);
  }
  if (s.repeatedWords.length) {
    const top = s.repeatedWords.slice(0, 3);
    priorities.push(`Watch repeated content words: ${top.map((r) => `“${r.word}” ×${r.count}`).join(', ')}. Vary one or two; keep the rest if repetition is deliberate.`);
  }
  if (s.repeatedStarters.length) {
    priorities.push(`Several sentences open with ${s.repeatedStarters.map((r) => `“${r.word}”`).join(', ')}. Recase a few openings for variety.`);
  }
  if (s.words >= 150) {
    if (s.dialogueLines === 0) {
      priorities.push('There is no dialogue in this passage. If a character wants something from another, consider letting a short exchange carry the tension.');
    } else if (s.dialogueRatio > 0.65) {
      priorities.push(`Dialogue is ${Math.round(s.dialogueRatio * 100)}% of the passage. Add a grounding beat or two so the scene does not feel like voices in a void.`);
    }
    if (s.sensory.per100 < 2) {
      priorities.push('Sensory grounding is light. Add one or two specific physical details — sound, temperature, texture — rather than more visual description.');
    }
  }
  if (!priorities.length) {
    priorities.push('No urgent mechanical problems. The next pass could test character motivation or scene structure rather than sentences.');
  }

  const notes = [...strengths.map((x) => `Strength: ${x}`), ...priorities.map((x) => `Priority: ${x}`)];
  return {
    text: '',
    notes,
    summary: `${s.words} words read in one pass — ${strengths.length} strength${strengths.length === 1 ? '' : 's'} noticed, ${priorities.length} priorit${priorities.length === 1 ? 'y' : 'ies'} to consider.`,
  };
}

// ---------- dispatcher ----------

function finish(
  action: AiAction,
  suggestedText: string,
  notes: string[],
  summary: string,
  operation: SuggestionOperation,
): AiResult {
  return { suggestedText, notes, summary, operation, provider: 'local' };
}

export function runLocalAction(request: AiRequest): AiResult {
  const { action, text, instruction, style } = request;
  const hasText = text.trim().length > 0;
  if (!hasText && action !== 'brainstorm') {
    throw new Error('There is nothing on the page yet. Select some text or write a few lines first.');
  }

  const instructionNote =
    instruction.trim().length > 0
      ? [
          `Local mode uses deterministic editorial rules, so it cannot interpret “${instruction.trim().slice(0, 70)}” freely. Connect the free cloud proxy in Settings for bespoke rewrites.`,
        ]
      : [];

  switch (action) {
    case 'proofread': {
      const out = proofreadText(text);
      const notes = out.log.map((l) => `${l.label}: ${l.count}${l.example ? ` — ${l.example}` : ''}`);
      if (out.flags.length) notes.push(...out.flags.map((f) => `Check: ${f}`));
      if (!out.log.length && !out.flags.length) notes.push('No typos, spacing errors, repeated words or missing apostrophes found.');
      return finish(action, out.text, notes, out.summary, 'replace');
    }
    case 'rewrite': {
      const out = rewriteText(text, style || 'clearer');
      return finish(action, out.text, [...out.notes, ...instructionNote], out.summary, 'replace');
    }
    case 'shorten': {
      const out = shortenText(text);
      return finish(action, out.text, [...out.notes, ...instructionNote], out.summary, 'replace');
    }
    case 'improve': {
      const out = rewriteText(text, 'improve');
      return finish(action, out.text, [...out.notes, ...instructionNote], out.summary, 'replace');
    }
    case 'expand': {
      const out = expandText(text);
      return finish(action, out.text, [...out.notes, ...instructionNote], out.summary, 'replace');
    }
    case 'continue': {
      const formMatch = request.context.match(/^Form:\s*(.+)$/m);
      const genreMatch = request.context.match(/^Genre:\s*(.+)$/m);
      const out = continuationSeeds(text, formMatch?.[1] ?? 'Novel', genreMatch?.[1] ?? '');
      return finish(action, out.text, [...out.notes, ...instructionNote], out.summary, 'append-after');
    }
    case 'analyze': {
      const out = analyzeLocal(text);
      return finish(action, '', out.notes, out.summary, 'note');
    }
    case 'critique': {
      const out = critiqueLocal(text);
      return finish(action, '', out.notes, out.summary, 'note');
    }
    case 'brainstorm': {
      const { ideas, summary } = brainstormLocal(request);
      return finish(action, '', [...ideas, ...instructionNote], summary, 'note');
    }
    default:
      throw new Error(`Unsupported action: ${action satisfies never}`);
  }
}
