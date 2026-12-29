import { countWords, splitWords } from '../text';

export function splitSentences(text: string): string[] {
  if (!text) return [];
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const matches = cleaned.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)/g);
  return (matches ?? [cleaned]).map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));
}

export function splitParagraphs(text: string): string[] {
  return text
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export function syllableCount(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  let s = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const groups = s.match(/[aeiouy]{1,2}/g);
  let n = groups ? groups.length : 1;
  if (w.endsWith('le') && !/[aeiouy]le$/.test(w)) n += 1;
  return Math.max(1, n);
}

export function fleschReadingEase(text: string): number {
  const sentences = Math.max(1, splitSentences(text).length);
  const words = splitWords(text);
  if (!words.length) return 0;
  const syllables = words.reduce((sum, w) => sum + syllableCount(w), 0);
  return 206.835 - 1.015 * (words.length / sentences) - 84.6 * (syllables / words.length);
}

export function readabilityLabel(score: number): string {
  if (score >= 80) return 'very easy';
  if (score >= 65) return 'plain English';
  if (score >= 50) return 'fairly readable';
  if (score >= 35) return 'difficult';
  return 'very dense';
}

export const CLICHES: { source: string; name: string; replace?: string }[] = [
  { source: 'at the end of the day', name: 'at the end of the day', replace: 'ultimately' },
  { source: 'avoid like the plague', name: 'avoid like the plague', replace: 'avoid' },
  { source: 'cold as ice', name: 'cold as ice', replace: 'icy' },
  { source: 'pale as a ghost', name: 'pale as a ghost', replace: 'ashen' },
  { source: 'quiet as a mouse', name: 'quiet as a mouse', replace: 'barely audible' },
  { source: 'quick as a flash', name: 'quick as a flash', replace: 'in a flash' },
  { source: 'heart pounded like a drum', name: 'heart pounded like a drum', replace: 'heart hammered' },
  { source: 'heart skipped a beat', name: 'heart skipped a beat' },
  { source: 'wave of relief washed over (him|her|them|me)', name: 'wave of relief washed over…', replace: 'relief flooded through' },
  { source: '(?:a )?shiver ran down (?:his|her|their|my) spine', name: 'a shiver ran down… spine', replace: 'shivered' },
  { source: 'let out a sigh', name: 'let out a sigh', replace: 'sighed' },
  { source: 'let out a breath', name: 'let out a breath', replace: 'exhaled' },
  { source: 'time stood still', name: 'time stood still' },
  { source: 'in the nick of time', name: 'in the nick of time', replace: 'just in time' },
  { source: 'only time will tell', name: 'only time will tell' },
  { source: 'little did (?:she|he|they|i) know', name: 'little did they know' },
  { source: 'dead silence', name: 'dead silence', replace: 'silence' },
  { source: 'deafening silence', name: 'deafening silence' },
  { source: 'tears streamed down', name: 'tears streamed down', replace: 'tears ran down' },
  { source: 'eyes widened in surprise', name: 'eyes widened in surprise', replace: 'eyes widened' },
  { source: 'breath caught in (?:his|her|their|my) throat', name: 'breath caught in… throat' },
  { source: 'blood ran cold', name: 'blood ran cold' },
  { source: 'butterflies in (?:his|her|their|my) stomach', name: 'butterflies in… stomach' },
  { source: 'in the blink of an eye', name: 'in the blink of an eye', replace: 'in an instant' },
  { source: 'like a ton of bricks', name: 'like a ton of bricks' },
  { source: 'tip of the iceberg', name: 'tip of the iceberg' },
  { source: 'calm before the storm', name: 'calm before the storm' },
  { source: 'crystal clear', name: 'crystal clear', replace: 'clear' },
  { source: 'light as a feather', name: 'light as a feather', replace: 'weightless' },
  { source: 'as luck would have it', name: 'as luck would have it', replace: 'luckily' },
];

export const FILTER_PHRASES = [
  'began to',
  'started to',
  'seemed to',
  'appeared to',
  'tried to',
  'felt',
  'saw',
  'heard',
  'noticed',
  'realized',
  'realised',
  'watched',
  'looked',
  'seemed',
  'could see',
  'could hear',
  'could feel',
  'wondered',
];

export const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'if', 'then', 'than', 'so', 'of', 'to', 'in', 'on', 'at', 'by',
  'for', 'with', 'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am', 'it', 'its',
  'this', 'that', 'these', 'those', 'he', 'she', 'they', 'we', 'you', 'i', 'him', 'her', 'them', 'us',
  'his', 'their', 'our', 'your', 'my', 'me', 'not', 'no', 'had', 'has', 'have', 'do', 'does', 'did',
  'would', 'could', 'should', 'will', 'can', 'may', 'might', 'must', 'there', 'here', 'when', 'what',
  'who', 'which', 'where', 'why', 'how', 'all', 'any', 'each', 'every', 'both', 'some', 'such', 'into',
  'over', 'under', 'again', 'further', 'once', 'about', 'after', 'before', 'up', 'down', 'out', 'off',
  'only', 'own', 'same', 'too', 'very', 'just', 'now', 'more', 'most', 'other', 'one', 'two', 'like',
  'said', 'says', 'one', 'back', 'still', 'even', 'well', 'because', 'while', 'through', 'against',
]);

const NON_ADVERBS = new Set([
  'only', 'family', 'families', 'early', 'daily', 'weekly', 'monthly', 'yearly', 'friendly', 'lonely',
  'lovely', 'ugly', 'silly', 'holy', 'supply', 'apply', 'reply', 'rely', 'imply', 'multiply', 'assembly',
  'ally', 'belly', 'jelly', 'rally', 'tally', 'bully', 'italy', 'july', 'jolly', 'chilly', 'curly',
  'deadly', 'elderly', 'lively', 'lowly', 'costly', 'likely', 'unlikely', 'kindly', 'orderly', 'quarterly',
]);

export function isAdverb(word: string): boolean {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  return w.length > 4 && w.endsWith('ly') && !NON_ADVERBS.has(w);
}

export function countMatches(text: string, source: string): number {
  try {
    const re = new RegExp(source, 'gi');
    return (text.match(re) ?? []).length;
  } catch {
    return 0;
  }
}

export function findMatches(text: string, source: string): string[] {
  try {
    const re = new RegExp(source, 'gi');
    return text.match(re) ?? [];
  } catch {
    return [];
  }
}

export function findCliches(text: string): { name: string; occurrences: number }[] {
  const out: { name: string; occurrences: number }[] = [];
  for (const c of CLICHES) {
    const n = countMatches(text, c.source);
    if (n > 0) out.push({ name: c.name, occurrences: n });
  }
  return out;
}

const PASSIVE_RE =
  /\b(?:was|were|been|being|is|are)\s+(?:\w+ly\s+)?(?:[a-z]+ed|written|shown|taken|given|known|seen|held|told|made|found|kept|left|built|sent|brought|thought|caught|driven|spoken|chosen|broken|stolen|hidden|forgotten|drawn|grown|blown|flown|thrown)\b/gi;

const PASSIVE_ADJECTIVES = new Set([
  'tired', 'interested', 'excited', 'surprised', 'worried', 'pleased', 'satisfied', 'married', 'scared',
  'afraid', 'bored', 'confused', 'embarrassed', 'frightened', 'amazed', 'annoyed', 'relaxed', 'exhausted',
  'pale', 'red', 'grey', 'gray', 'blue', 'closed', 'open', 'gone', 'done', 'worn', 'bent', 'broken',
  'dressed', 'seated', 'lost', 'dead', 'alone', 'awake', 'asleep', 'alive', 'ready', 'used',
]);

export function findPassive(text: string): string[] {
  const out: string[] = [];
  const re = new RegExp(PASSIVE_RE.source, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const phrase = m[0].toLowerCase();
    const participle = phrase.split(/\s+/).pop() ?? '';
    if (PASSIVE_ADJECTIVES.has(participle)) continue;
    out.push(m[0]);
  }
  return out;
}

export function findFilterPhrases(text: string): { phrase: string; count: number }[] {
  const lower = text.toLowerCase();
  const out: { phrase: string; count: number }[] = [];
  for (const phrase of FILTER_PHRASES) {
    const re = new RegExp(`\\b${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');
    const n = (lower.match(re) ?? []).length;
    if (n > 0) out.push({ phrase, count: n });
  }
  return out;
}

export function topRepeatedContentWords(text: string, minCount = 3, limit = 6): { word: string; count: number }[] {
  const words = splitWords(text.toLowerCase()).filter((w) => w.length > 3 && !STOPWORDS.has(w));
  const counts = new Map<string, number>();
  for (const w of words) counts.set(w, (counts.get(w) ?? 0) + 1);
  return [...counts.entries()]
    .filter(([, n]) => n >= minCount)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([word, count]) => ({ word, count }));
}

export const SENSORY_LEXICON: Record<'sight' | 'sound' | 'smell' | 'taste' | 'touch', string[]> = {
  sight: [
    'glow', 'glowed', 'glowing', 'gleam', 'gleamed', 'shimmer', 'shimmered', 'shadow', 'shadows', 'dark',
    'darkness', 'light', 'lights', 'bright', 'pale', 'grey', 'gray', 'red', 'blue', 'green', 'gold',
    'golden', 'silver', 'amber', 'crimson', 'black', 'white', 'colour', 'color', 'blur', 'blurred',
    'flicker', 'flickered', 'stared', 'glistened', 'sparkled', 'dim', 'faded', 'transparent', 'haze',
    'silhouette', 'glint', 'glinted', 'stained', 'bloomed', 'streaked',
  ],
  sound: [
    'whisper', 'whispered', 'echo', 'echoed', 'hum', 'hummed', 'ring', 'rang', 'ringing', 'clatter',
    'clattered', 'creak', 'creaked', 'groan', 'groaned', 'scream', 'screamed', 'shout', 'shouted',
    'murmur', 'murmured', 'hiss', 'hissed', 'rustle', 'rustled', 'thud', 'thudded', 'patter', 'pattered',
    'roar', 'roared', 'chimed', 'sang', 'cry', 'cried', 'laugh', 'laughed', 'sob', 'sobbed', 'click',
    'clicked', 'footstep', 'footsteps', 'sigh', 'sighed', 'mutter', 'muttered', 'rattle', 'rattled',
    'buzz', 'buzzed', 'crash', 'crashed', 'splash', 'splashed', 'groaning', 'creaking', 'whispering',
  ],
  smell: [
    'smell', 'smelled', 'smelt', 'scent', 'scented', 'aroma', 'reek', 'reeked', 'stank', 'stench',
    'fragrance', 'perfume', 'odour', 'odor', 'smoke', 'smoky', 'woodsmoke', 'pine', 'musty', 'mould',
    'mold', 'brine', 'fishy', 'coffee', 'bread', 'turf', 'incense', 'diesel', 'decay', 'rotting',
  ],
  taste: [
    'taste', 'tasted', 'bitter', 'sweet', 'sour', 'salty', 'metallic', 'tang', 'savour', 'savor',
    'savoured', 'savored', 'bittersweet', 'spicy', 'bland', 'delicious', 'stale', 'coppery', 'mouth',
    'sweetness', 'saltiness', 'sweetened',
  ],
  touch: [
    'cold', 'colder', 'warm', 'warmer', 'hot', 'heat', 'rough', 'smooth', 'damp', 'wet', 'dry', 'grit',
    'gritty', 'sticky', 'slick', 'sharp', 'soft', 'hard', 'heavy', 'weight', 'ache', 'ached', 'aching',
    'sting', 'stung', 'burn', 'burned', 'burning', 'tingle', 'tingled', 'tremble', 'trembled', 'shiver',
    'shivered', 'sweat', 'clammy', 'coarse', 'silky', 'chill', 'chilly', 'frost', 'freezing', 'scalding',
    'pressure', 'numb', 'raw', 'sore', 'tender', 'clammy',
  ],
};

export type SensoryCategory = keyof typeof SENSORY_LEXICON;

export function sensoryCounts(text: string): Record<SensoryCategory | 'total' | 'per100', number> & {
  dominant: SensoryCategory | null;
} {
  const lower = text.toLowerCase();
  const counts: Record<SensoryCategory, number> = { sight: 0, sound: 0, smell: 0, taste: 0, touch: 0 };
  (Object.keys(SENSORY_LEXICON) as SensoryCategory[]).forEach((cat) => {
    let total = 0;
    for (const w of SENSORY_LEXICON[cat]) {
      const re = new RegExp(`\\b${w}\\b`, 'gi');
      total += (lower.match(re) ?? []).length;
    }
    counts[cat] = total;
  });
  const total = counts.sight + counts.sound + counts.smell + counts.taste + counts.touch;
  const words = Math.max(1, countWords(text));
  let dominant: SensoryCategory | null = null;
  let max = 0;
  (Object.keys(counts) as SensoryCategory[]).forEach((cat) => {
    if (counts[cat] > max) {
      max = counts[cat];
      dominant = cat;
    }
  });
  return {
    ...counts,
    total,
    per100: (total / words) * 100,
    dominant: max > 0 ? dominant : null,
  };
}

export function sensoryKeywordsIn(text: string): Partial<Record<SensoryCategory, string[]>> {
  const lower = text.toLowerCase();
  const out: Partial<Record<SensoryCategory, string[]>> = {};
  (Object.keys(SENSORY_LEXICON) as SensoryCategory[]).forEach((cat) => {
    const found = new Set<string>();
    for (const w of SENSORY_LEXICON[cat]) {
      const re = new RegExp(`\\b${w}\\b`, 'gi');
      const m = lower.match(re);
      if (m) found.add(w);
    }
    if (found.size) out[cat] = [...found];
  });
  return out;
}

export interface ProseStats {
  words: number;
  sentences: number;
  paragraphs: number;
  avgSentence: number;
  sentenceLengths: number[];
  longSentences: number;
  veryLongSentences: number;
  shortSentences: number;
  readability: number;
  readabilityLabel: string;
  adverbs: number;
  adverbRatio: number;
  passive: string[];
  filterPhrases: { phrase: string; count: number }[];
  cliches: { name: string; occurrences: number }[];
  repeatedWords: { word: string; count: number }[];
  dialogueWords: number;
  dialogueRatio: number;
  dialogueLines: number;
  sensory: ReturnType<typeof sensoryCounts>;
  repeatedStarters: { word: string; count: number }[];
  firstPerson: number;
  thirdPerson: number;
  pastTense: number;
  presentTense: number;
}

export function proseStats(text: string): ProseStats {
  const wordsArr = splitWords(text);
  const words = wordsArr.length;
  const sentences = splitSentences(text);
  const lengths = sentences.map((s) => countWords(s));
  const avgSentence = sentences.length ? words / sentences.length : 0;
  const adverbs = wordsArr.filter(isAdverb).length;
  const passive = findPassive(text);
  const filterPhrases = findFilterPhrases(text);
  const cliches = findCliches(text);
  const repeatedWords = topRepeatedContentWords(text);
  const dialogueLines = text.match(/[“"][^”"]+[”"]/g) ?? [];
  const dialogueWords = dialogueLines.reduce((sum, l) => sum + countWords(l), 0);
  const sensory = sensoryCounts(text);
  const starterCounts = new Map<string, number>();
  for (const s of sentences) {
    const first = splitWords(s)[0]?.toLowerCase();
    if (first && !STOPWORDS.has(first)) starterCounts.set(first, (starterCounts.get(first) ?? 0) + 1);
  }
  const repeatedStarters = [...starterCounts.entries()]
    .filter(([, n]) => n >= 3)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([word, count]) => ({ word, count }));
  const lower = ` ${text.toLowerCase()} `;
  const firstPerson = (lower.match(/\b(i|me|my|mine|we|us|our)\b/g) ?? []).length;
  const thirdPerson = (lower.match(/\b(he|she|him|her|his|they|them|their)\b/g) ?? []).length;
  const readability = words ? fleschReadingEase(text) : 0;
  const dialogueRatio = words ? dialogueWords / words : 0;
  return {
    words,
    sentences: sentences.length,
    paragraphs: splitParagraphs(text).length,
    avgSentence,
    sentenceLengths: lengths,
    longSentences: lengths.filter((n) => n > 28).length,
    veryLongSentences: lengths.filter((n) => n > 38).length,
    shortSentences: lengths.filter((n) => n > 0 && n < 6).length,
    readability,
    readabilityLabel: readabilityLabel(readability),
    adverbs,
    adverbRatio: words ? adverbs / words : 0,
    passive,
    filterPhrases,
    cliches,
    repeatedWords,
    dialogueWords,
    dialogueRatio,
    dialogueLines: dialogueLines.length,
    sensory,
    repeatedStarters,
    firstPerson,
    thirdPerson,
    pastTense: (lower.match(/\b\w+ed\b/g) ?? []).length,
    presentTense: (lower.match(/\b(is|are|walks?|runs?|looks?|says?|feels?|takes?|opens?|closes?)\b/g) ?? []).length,
  };
}

export const COMMON_MISSPELLINGS: Record<string, string> = {
  teh: 'the',
  adn: 'and',
  nad: 'and',
  recieve: 'receive',
  recieved: 'received',
  recieving: 'receiving',
  definately: 'definitely',
  seperate: 'separate',
  seperated: 'separated',
  occured: 'occurred',
  occuring: 'occurring',
  alot: 'a lot',
  untill: 'until',
  wierd: 'weird',
  thier: 'their',
  becuase: 'because',
  beleive: 'believe',
  beleived: 'believed',
  acheive: 'achieve',
  acheived: 'achieved',
  tommorow: 'tomorrow',
  tommorrow: 'tomorrow',
  accomodate: 'accommodate',
  neccessary: 'necessary',
  necessery: 'necessary',
  publically: 'publicly',
  arguement: 'argument',
  calender: 'calendar',
  embarass: 'embarrass',
  existance: 'existence',
  foriegn: 'foreign',
  goverment: 'government',
  occassion: 'occasion',
  priviledge: 'privilege',
  truely: 'truly',
  writting: 'writing',
  begining: 'beginning',
  comming: 'coming',
  suprise: 'surprise',
  suprized: 'surprised',
  realy: 'really',
  finaly: 'finally',
  actualy: 'actually',
  basicly: 'basically',
  whcih: 'which',
  taht: 'that',
  hte: 'the',
  fo: 'of',
  ot: 'to',
  siad: 'said',
  tryed: 'tried',
  cryed: 'cried',
  stoped: 'stopped',
  planed: 'planned',
  runing: 'running',
  dissapear: 'disappear',
  dissapeared: 'disappeared',
  appologize: 'apologize',
  arguements: 'arguments',
  athmosphere: 'atmosphere',
  concience: 'conscience',
  curiousity: 'curiosity',
  dissapointed: 'disappointed',
  enviroment: 'environment',
  feasable: 'feasible',
  gratefull: 'grateful',
  humourous: 'humorous',
  independant: 'independent',
  judgement: 'judgment',
  maintenence: 'maintenance',
  millenium: 'millennium',
  noticable: 'noticeable',
  occassionally: 'occasionally',
  persistant: 'persistent',
  questionaire: 'questionnaire',
  rythm: 'rhythm',
  rythym: 'rhythm',
  seige: 'siege',
  supercede: 'supersede',
  tendancy: 'tendency',
  wierdly: 'weirdly',
  withold: 'withhold',
};
