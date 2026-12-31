export type WritingMode =
  | 'drafting'
  | 'editing'
  | 'brainstorming'
  | 'proofreading'
  | 'outlining'
  | 'critique';

export type ProjectType =
  | 'Novel'
  | 'Novella'
  | 'Short Story'
  | 'Essay'
  | 'Memoir'
  | 'Poetry'
  | 'Other';

export type CoverTheme =
  | 'ember'
  | 'forest'
  | 'midnight'
  | 'plum'
  | 'ocean'
  | 'ochre'
  | 'rose'
  | 'slate';

export interface Project {
  id: string;
  title: string;
  author: string;
  type: ProjectType;
  genre: string;
  synopsis: string;
  targetWords: number;
  dailyTarget: number;
  deadline: string | null;
  cover: CoverTheme;
  pinned: boolean;
  sample?: boolean;
  tags: string[];
  currentMode: WritingMode;
  dailyWords: Record<string, number>;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number;
}

export interface Folder {
  id: string;
  projectId: string;
  title: string;
  color: string;
  order: number;
}

export type ChapterStatus = 'outline' | 'drafting' | 'revising' | 'done';

export interface Chapter {
  id: string;
  projectId: string;
  folderId: string | null;
  title: string;
  kind: 'chapter' | 'scene';
  content: string;
  order: number;
  status: ChapterStatus;
  summary: string;
  outline: string;
  notes: string;
  targetWords: number;
  createdAt: number;
  updatedAt: number;
}

export interface Character {
  id: string;
  projectId: string;
  name: string;
  role: string;
  age: string;
  pronouns: string;
  appearance: string;
  personality: string;
  motivation: string;
  backstory: string;
  voice: string;
  secrets: string;
  arc: string;
  tags: string[];
  color: string;
  createdAt: number;
  updatedAt: number;
}

export interface Relationship {
  id: string;
  projectId: string;
  fromId: string;
  toId: string;
  label: string;
  description: string;
  createdAt: number;
}

export interface Setting {
  id: string;
  projectId: string;
  name: string;
  kind: string;
  description: string;
  atmosphere: string;
  sensory: string;
  significance: string;
  createdAt: number;
  updatedAt: number;
}

export interface WorldEntry {
  id: string;
  projectId: string;
  category: string;
  title: string;
  content: string;
  createdAt: number;
  updatedAt: number;
}

export type ThreadType = 'plot' | 'subplot' | 'mystery' | 'clue' | 'promise';
export type ThreadStatus = 'open' | 'resolved' | 'abandoned';

export interface PlotThread {
  id: string;
  projectId: string;
  title: string;
  type: ThreadType;
  description: string;
  status: ThreadStatus;
  setupChapterId: string | null;
  payoffChapterId: string | null;
  notes: string;
  createdAt: number;
  updatedAt: number;
}

export interface TimelineEvent {
  id: string;
  projectId: string;
  title: string;
  when: string;
  order: number;
  description: string;
  chapterId: string | null;
  characterIds: string[];
  importance: 'minor' | 'major' | 'pivotal';
  createdAt: number;
  updatedAt: number;
}

export type BeatStatus = 'todo' | 'drafted' | 'done';

export interface PlotBeat {
  id: string;
  projectId: string;
  structure: string;
  title: string;
  description: string;
  order: number;
  chapterId: string | null;
  status: BeatStatus;
}

export type ResearchType = 'note' | 'reference' | 'inspiration' | 'fact' | 'link';

export interface ResearchItem {
  id: string;
  projectId: string;
  title: string;
  type: ResearchType;
  content: string;
  sourceUrl: string;
  tags: string[];
  pinned: boolean;
  chapterId: string | null;
  createdAt: number;
  updatedAt: number;
}

export type VersionReason = 'manual' | 'autosave' | 'pre-ai' | 'restore' | 'initial';

export interface Version {
  id: string;
  projectId: string;
  chapterId: string;
  chapterTitle: string;
  content: string;
  wordCount: number;
  label: string;
  reason: VersionReason;
  createdAt: number;
}

export type AiAction =
  | 'continue'
  | 'rewrite'
  | 'expand'
  | 'shorten'
  | 'improve'
  | 'critique'
  | 'brainstorm'
  | 'analyze'
  | 'proofread';

export type SuggestionOperation = 'replace' | 'append-after' | 'note';

export interface Suggestion {
  id: string;
  projectId: string;
  chapterId: string;
  chapterTitle: string;
  action: AiAction;
  focus?: string;
  scope: 'selection' | 'chapter';
  originalText: string;
  suggestedText: string;
  baseHtml: string;
  markerToken?: string;
  summary: string;
  notes: string[];
  operation: SuggestionOperation;
  provider: 'local' | 'cloud';
  model?: string;
  status: 'pending' | 'applied' | 'dismissed';
  createdAt: number;
  appliedAt?: number;
}

export type CanonCategory =
  | 'character'
  | 'world'
  | 'event'
  | 'relationship'
  | 'rule'
  | 'other';

export interface CanonFact {
  id: string;
  projectId: string;
  subject: string;
  attribute: string;
  value: string;
  detail: string;
  category: CanonCategory;
  sourceChapterId: string | null;
  locked: boolean;
  status: 'active' | 'retconned';
  createdAt: number;
  updatedAt: number;
}

export interface WritingSession {
  id: string;
  projectId: string;
  chapterId: string | null;
  startedAt: number;
  endedAt: number | null;
  seconds: number;
  wordsWritten: number;
  date: string;
}

export type AiBackend = 'pollinations' | 'gemini' | 'groq' | 'openrouter' | 'mistral' | 'custom' | 'proxy';

export interface AiSettings {
  provider: 'local' | 'cloud';
  /** Where "cloud" runs: a keyless/keyed provider called straight from this browser, or the self-hosted /api/ai proxy. */
  backend: AiBackend;
  /** Per-provider free API keys. Stored only in this browser and stripped from every backup/sync file. */
  apiKeys: Partial<Record<AiBackend, string>>;
  baseUrl: string;
  model: string;
  customInstructions: string;
  temperature: number;
  preserveVoice: boolean;
}

export type ThemeId = 'light' | 'imperial' | 'midnight' | 'dark';
export type ThemeChoice = ThemeId | 'system';

export interface Settings {
  theme: ThemeChoice;
  editorFont: 'serif' | 'sans';
  editorFontSize: number;
  editorLineHeight: number;
  editorWidth: 'narrow' | 'classic' | 'wide';
  defaultMode: WritingMode;
  dailyGoalDefault: number;
  ai: AiSettings;
}

export interface WorkspaceData {
  chapters: Chapter[];
  folders: Folder[];
  characters: Character[];
  relationships: Relationship[];
  settings: Setting[];
  worldbuilding: WorldEntry[];
  plotThreads: PlotThread[];
  timeline: TimelineEvent[];
  beats: PlotBeat[];
  research: ResearchItem[];
  versions: Version[];
  suggestions: Suggestion[];
  sessions: WritingSession[];
  canonFacts: CanonFact[];
}

export type WorkspaceKey = keyof WorkspaceData;

export interface AiRequest {
  action: AiAction;
  text: string;
  instruction: string;
  style?: string;
  focus?: string;
  context: string;
  form: string;
}

export interface AiResult {
  suggestedText: string;
  summary: string;
  notes: string[];
  operation: SuggestionOperation;
  provider: 'local' | 'cloud';
  model?: string;
}

export interface AiStatus {
  configured: boolean;
  provider: string | null;
  models: string[];
  hint?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  provider?: 'local' | 'cloud';
  model?: string;
  error?: boolean;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatHints {
  projectTitle: string;
  chapterTitle: string;
  chapterTitles: string[];
  characters: { name: string; role: string; motivation: string; voice: string }[];
  threads: { title: string; type: string; status: string }[];
  places: string[];
  lastLine: string;
}

export interface ChatRequest {
  messages: ChatTurn[];
  context: string;
  text: string;
  form: string;
  instruction?: string;
  hints?: ChatHints;
}

export const AI_ACTIONS: {
  id: AiAction;
  label: string;
  hint: string;
  group: 'draft' | 'shape' | 'review';
}[] = [
  { id: 'continue', label: 'Continue', hint: 'Pick up where the prose stops', group: 'draft' },
  { id: 'rewrite', label: 'Rewrite', hint: 'Recast the passage in a chosen style', group: 'shape' },
  { id: 'expand', label: 'Expand', hint: 'Deepen a moment with concrete detail', group: 'shape' },
  { id: 'shorten', label: 'Shorten', hint: 'Tighten without losing meaning', group: 'shape' },
  { id: 'improve', label: 'Improve', hint: 'Clarity, rhythm and fresh verbs', group: 'shape' },
  { id: 'proofread', label: 'Proofread', hint: 'Mechanics, typos and punctuation', group: 'review' },
  { id: 'critique', label: 'Critique', hint: 'Candid editorial feedback', group: 'review' },
  { id: 'analyze', label: 'Analyse', hint: 'Readability and prose metrics', group: 'review' },
  { id: 'brainstorm', label: 'Brainstorm', hint: 'Angles, complications and what-ifs', group: 'review' },
];

export const WRITING_MODES: {
  id: WritingMode;
  label: string;
  tip: string;
  defaultAction: AiAction;
}[] = [
  {
    id: 'drafting',
    label: 'Drafting',
    tip: 'Permission to be messy. Keep the momentum; polish later.',
    defaultAction: 'continue',
  },
  {
    id: 'editing',
    label: 'Editing',
    tip: 'Shape what is on the page. Cut what does not earn its place.',
    defaultAction: 'improve',
  },
  {
    id: 'brainstorming',
    label: 'Brainstorming',
    tip: 'Generate before you judge. Collect options, then choose.',
    defaultAction: 'brainstorm',
  },
  {
    id: 'proofreading',
    label: 'Proofreading',
    tip: 'Sweep for mechanics: spelling, punctuation and repeated words.',
    defaultAction: 'proofread',
  },
  {
    id: 'outlining',
    label: 'Outlining',
    tip: 'See the skeleton. What must happen next, and why?',
    defaultAction: 'brainstorm',
  },
  {
    id: 'critique',
    label: 'Critique',
    tip: 'Read like a trusted editor. Name what works and what wobbles.',
    defaultAction: 'critique',
  },
];

export const COVER_THEMES: { id: CoverTheme; label: string }[] = [
  { id: 'ember', label: 'Ember' },
  { id: 'forest', label: 'Forest' },
  { id: 'midnight', label: 'Midnight' },
  { id: 'plum', label: 'Plum' },
  { id: 'ocean', label: 'Ocean' },
  { id: 'ochre', label: 'Ochre' },
  { id: 'rose', label: 'Rose' },
  { id: 'slate', label: 'Slate' },
];

export const PLOT_STRUCTURES: Record<
  string,
  { label: string; beats: { title: string; description: string }[] }
> = {
  'three-act': {
    label: 'Three-Act Structure',
    beats: [
      { title: 'Hook / Opening image', description: 'Show the world and the wound before the story disrupts them.' },
      { title: 'Inciting incident', description: 'The event that forces the protagonist off balance.' },
      { title: 'Debate', description: 'The protagonist resists, weighs the risk, and chooses to act.' },
      { title: 'First plot point', description: 'They cross into the new situation with no easy way back.' },
      { title: 'Rising complications', description: 'Obstacles escalate and relationships are tested.' },
      { title: 'Midpoint reversal', description: 'A revelation or reversal changes the stakes and the goal.' },
      { title: 'All is lost', description: 'The lowest point. The old approach fails completely.' },
      { title: 'Dark night of the soul', description: 'The protagonist confronts the lie they believed.' },
      { title: 'Climax', description: 'The final confrontation proves (or tests) the change.' },
      { title: 'Resolution', description: 'The new normal. Show what has been won and what it cost.' },
    ],
  },
  'save-the-cat': {
    label: 'Save the Cat (15 beats)',
    beats: [
      { title: 'Opening image', description: 'A snapshot of the protagonist before change.' },
      { title: 'Theme stated', description: 'Someone hints at the story’s central lesson.' },
      { title: 'Set-up', description: 'Establish the everyday world and what needs fixing.' },
      { title: 'Catalyst', description: 'The news or event that disrupts the status quo.' },
      { title: 'Debate', description: 'Should they go? What is holding them back?' },
      { title: 'Break into two', description: 'The protagonist chooses to enter the upside-down world.' },
      { title: 'B story', description: 'Introduce the relationship or subplot carrying the theme.' },
      { title: 'Fun and games', description: 'The promise of the premise; explore the new world.' },
      { title: 'Midpoint', description: 'A false victory or defeat raises the stakes.' },
      { title: 'Bad guys close in', description: 'External pressure tightens; internal cracks show.' },
      { title: 'All is lost', description: 'The whiff of death; something must end.' },
      { title: 'Dark night of the soul', description: 'Grief, reflection, and the insight that changes everything.' },
      { title: 'Break into three', description: 'The synthesis: the protagonist chooses a new way forward.' },
      { title: 'Finale', description: 'The plan is executed, tested, and the villain defeated.' },
      { title: 'Final image', description: 'A mirror of the opening that proves the change.' },
    ],
  },
  'hero-journey': {
    label: "Hero's Journey",
    beats: [
      { title: 'Ordinary world', description: 'The hero’s familiar life and its limits.' },
      { title: 'Call to adventure', description: 'A challenge or invitation disrupts the ordinary.' },
      { title: 'Refusal of the call', description: 'Fear or duty pulls the hero back.' },
      { title: 'Meeting the mentor', description: 'Guidance, a gift, or a push across the threshold.' },
      { title: 'Crossing the threshold', description: 'The hero commits and enters the unknown.' },
      { title: 'Tests, allies, enemies', description: 'Lessons learned through escalating trials.' },
      { title: 'Approach to the inmost cave', description: 'Preparation for the central ordeal.' },
      { title: 'The ordeal', description: 'The greatest confrontation; a symbolic death and rebirth.' },
      { title: 'The reward', description: 'The elixir, insight, or object won by surviving.' },
      { title: 'The road back', description: 'The hero returns, pursued or changed.' },
      { title: 'Resurrection', description: 'The final test proves the transformation.' },
      { title: 'Return with the elixir', description: 'The hero brings something of value home.' },
    ],
  },
  'story-circle': {
    label: 'Story Circle (8 steps)',
    beats: [
      { title: 'You', description: 'A character in a zone of comfort.' },
      { title: 'Need', description: 'They want something — but something else is needed.' },
      { title: 'Go', description: 'They enter an unfamiliar situation.' },
      { title: 'Search', description: 'They adapt to the new world while searching.' },
      { title: 'Find', description: 'They get what they wanted — at a price.' },
      { title: 'Take', description: 'They pay a heavy price for it.' },
      { title: 'Return', description: 'They return to the familiar world, changed.' },
      { title: 'Change', description: 'They have changed. The circle closes.' },
    ],
  },
  'kishotenketsu': {
    label: 'Kishōtenketsu',
    beats: [
      { title: 'Ki — Introduction', description: 'Establish the characters and situation.' },
      { title: 'Shō — Development', description: 'Deepen the situation without conflict yet.' },
      { title: 'Ten — Twist', description: 'An unexpected turn or juxtaposition recontextualises everything.' },
      { title: 'Ketsu — Conclusion', description: 'Reconcile the twist with the opening; find resonance.' },
    ],
  },
};

export const PROJECT_TYPES: ProjectType[] = [
  'Novel',
  'Novella',
  'Short Story',
  'Essay',
  'Memoir',
  'Poetry',
  'Other',
];

export const GENRES = [
  'Literary Fiction',
  'Romance',
  'Mystery',
  'Suspense',
  'Thriller',
  'Fantasy',
  'Science Fiction',
  'Historical Fiction',
  'Horror',
  'Contemporary',
  'Personal Essay',
  'Other',
];
