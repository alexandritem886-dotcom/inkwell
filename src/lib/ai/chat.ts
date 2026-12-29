import type { ChatHints, ChatRequest, ChatTurn } from '../../types';
import { analyzeDescription, analyzeDialogue, estimateTension } from './analyzers';
import { runLocalAction } from './local';
import type { Character } from '../../types';

const pick = <T,>(list: T[], seed: number): T => list[Math.abs(seed) % list.length];
const seedOf = (s: string): number => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
};

function bullets(items: string[]): string {
  return items.map((i) => `• ${i}`).join('\n');
}

function quotedPassage(msg: string): string | null {
  const curly = msg.match(/[“"]([^”"]{30,})[”"]/);
  if (curly) return curly[1].trim();
  const m = msg.match(/:\s*([\s\S]{30,})$/);
  return m ? m[1].trim() : null;
}

function topicOf(msg: string): string {
  const clean = msg
    .replace(/[?!.]+/g, '')
    .replace(/^(can you|could you|please|help me|i need to|i want to|how do i|how should i|what should i)\s+/i, '')
    .trim();
  return clean.length > 70 ? `${clean.slice(0, 67)}…` : clean || 'this';
}

function storyAnchors(hints?: ChatHints): string[] {
  if (!hints) return [];
  const out: string[] = [];
  const lead = hints.characters[0];
  if (lead) out.push(`${lead.name}${lead.motivation ? ` (${lead.motivation.replace(/\.$/, '')})` : ''}`);
  if (hints.characters[1]) out.push(hints.characters[1].name);
  const thread = hints.threads.find((t) => t.status === 'open') ?? hints.threads[0];
  if (thread) out.push(`the open thread “${thread.title}”`);
  if (hints.places[0]) out.push(hints.places[0]);
  return out;
}

function chapterMetrics(hints: ChatHints | undefined, text: string, lead?: string) {
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const desc = analyzeDescription(text);
  const cast = (hints?.characters ?? []).map(
    (c) =>
      ({
        id: c.name,
        projectId: 'local',
        name: c.name,
        role: c.role,
        age: '',
        pronouns: '',
        appearance: '',
        personality: '',
        motivation: c.motivation,
        backstory: '',
        voice: c.voice,
        secrets: '',
        arc: '',
        tags: [],
        color: '#244a40',
        createdAt: 0,
        updatedAt: 0,
      }) as Character,
  );
  const dia = analyzeDialogue(text, cast);
  const tension = estimateTension(text);
  return { words, desc, dia, tension, lead };
}

function replyFeedback(req: ChatRequest, hints: ChatHints | undefined, text: string): string {
  const prose = text.trim();
  if (!prose) {
    return 'There is no prose in this chapter yet, so there is nothing to measure. Paste or write a few paragraphs and ask again — or tell me the scene you have in mind and we can shape it together.';
  }
  const m = chapterMetrics(hints, prose);
  const lines: string[] = [];
  lines.push(`Here is what I can see in “${hints?.chapterTitle ?? 'this chapter'}” (${m.words} words):`);
  lines.push('');
  const obs: string[] = [];
  obs.push(`Tension reads ${m.tension}/100 — ${m.tension >= 55 ? 'strong forward pressure' : m.tension >= 30 ? 'steady but it could tighten' : 'quiet; consider one sharper want or obstacle in the scene'}.`);
  const sens = m.desc.sensory;
  const topName = sens.dominant;
  obs.push(
    topName && sens.total > 0
      ? `Sensory balance leans on ${topName} (${sens[topName]} of ${sens.total} sensory hits). ${m.desc.flags.find((f) => f.type === 'balance')?.detail ?? 'Mix in one or two other senses where the scene slows down.'}`
      : 'Sensory detail is thin. Anchor the scene with two or three concrete sights, sounds or textures instead of abstractions.',
  );
  obs.push(
    m.dia.lineCount > 0
      ? `Dialogue: ${m.dia.lineCount} spoken lines, ${Math.round(m.dia.dialogueRatio * 100)}% of the text. ${m.dia.adverbTagCount > 0 ? `${m.dia.adverbTagCount} adverb speech tag(s) — let the line carry the tone instead.` : 'Speech tags are clean.'}`
      : 'No spoken dialogue yet. If the chapter is a confrontation or homecoming, a few lines of talk will break up the narration.',
  );
  if (m.dia.unattributed > 0) obs.push(`${m.dia.unattributed} line(s) have no clear speaker — check a reader can follow who is talking.`);
  if (m.dia.longSpeeches.length) obs.push(`${m.dia.longSpeeches.length} long speech(es) run past 45 words; break them with action beats or interruption.`);
  lines.push(bullets(obs));
  lines.push('');
  const anchor = hints?.characters[0]?.name;
  lines.push(
    anchor
      ? `One craft question to test it: what does ${anchor} want in this chapter that she or he cannot have yet? If the answer is not on the page, that is the first revision I would make.`
      : 'One craft question to test it: what does the viewpoint character want in this chapter that they cannot have yet? If the answer is not on the page, start there.',
  );
  return lines.join('\n');
}

function replyWhatNext(hints?: ChatHints, text?: string): string {
  const chars = hints?.characters ?? [];
  const lead = chars[0]?.name ?? 'your protagonist';
  const leadStart = chars[0]?.name ?? 'Your protagonist';
  const second = chars[1]?.name ?? 'the person closest to them';
  const open = (hints?.threads ?? []).filter((t) => t.status !== 'resolved');
  const thread = open[0];
  const titles = hints?.chapterTitles ?? [];
  const last = (text ?? '').trim().split(/\n+/).filter(Boolean).pop();
  const lines: string[] = [];
  lines.push('Three directions from where you stopped:');
  lines.push('');
  const opts: string[] = [];
  if (thread) {
    opts.push(`Press the thread. ${leadStart} gets one hard piece of evidence about “${thread.title}” — and it costs them something to take it. Force a choice before the chapter ends.`);
  } else {
    opts.push(`Interrupt the plan. ${leadStart} arrives somewhere they were not supposed to be, and ${second} is already there. Let the scene end before either explains.`);
  }
  opts.push(`Flip the power. Whoever has been answering questions refuses to answer one. A small lie in ${lead}'s own account gives ${second} leverage and the reader a reason to doubt them.`);
  if (titles.length > 1) {
    const nextTitle = titles[Math.min(titles.length - 1, 1)];
    opts.push(`Bridge to “${nextTitle}”. End on a concrete image or object that must be picked up next — a door left open, a lamp still burning, a name said out loud.`);
  } else {
    opts.push(`End on a turn, not a summary. Let the last line be a decision or a refusal the reader has not seen coming.`);
  }
  lines.push(bullets(opts));
  if (last) {
    lines.push('');
    lines.push(`You currently stop on: “${last.length > 140 ? `${last.slice(0, 137)}…` : last}”`);
    lines.push('That line is a door. Choose which of the three directions feels most like your book, and if you want a draft continuation, use the Continue action — it opens as a reviewable preview.');
  }
  return lines.join('\n');
}

function replyTwist(hints?: ChatHints): string {
  const lead = hints?.characters[0]?.name ?? 'the protagonist';
  const second = hints?.characters[1]?.name ?? 'the ally';
  const thread = hints?.threads[0]?.title;
  const ideas = [
    `${lead}'s memory of the opening event is accurate in detail but wrong about who was present.`,
    `${second} has been protecting ${lead} from a truth, and the protection has just become dangerous.`,
    `An object thought lost reappears in the last place anyone would look — with someone else's handwriting on it.`,
    thread ? `“${thread}” is resolved in the worst possible way: the answer is true, and nobody believes it.` : `The obvious suspect is innocent of the crime and guilty of something worse.`,
    `A rule the reader accepted in the first act is revealed to have an exception — and ${lead} is the exception.`,
    `Help arrives from someone who benefits if ${lead} fails.`,
  ];
  return ['Twists that grow out of what you already have — pick one and build toward it:', '', bullets(ideas)].join('\n');
}

function replyNames(hints?: ChatHints): string {
  const cast = (hints?.characters ?? []).map((c) => c.name.split(' ')[0]).filter(Boolean);
  const sets: [string, string][][] = [
    [
      ['Isolde', 'old-world and dramatic; suits someone with a secret.'],
      ['Bram', 'blunt and sturdy; good for a loyal ally or a rival.'],
      ['Odessa', 'travels well; gives a character instant presence on the page.'],
      ['Tobias', 'warm and familiar; easy for readers to hold onto.'],
      ['Wren', 'small and sharp; memorable in dialogue.'],
      ['Calloway', 'a surname as a first name; fits an authority figure or an outsider.'],
    ],
    [
      ['Maren', 'plain Anglo-Saxon root; fits an insider.'],
      ['Silas', 'slightly offbeat; suits an outsider or someone with something to hide.'],
      ['Juno', 'crisp and bright; good for a character with bite.'],
      ['Oswin', 'soft and old-fashioned; gives a sense of history.'],
      ['Petra', 'solid and grounded; works for a steady presence.'],
      ['Hale', 'short and strong; sounds like a survivor.'],
    ],
    [
      ['Corwin', 'old English; suits a rival or an uneasy ally.'],
      ['Linnea', 'lyrical; gives a gentle, observant character.'],
      ['Dax', 'modern and sharp; fits someone reckless or charming.'],
      ['Mireille', 'distinctive and musical; memorable at first mention.'],
      ['Rook', 'single syllable, hard edge; suits a watcher or a schemer.'],
      ['Tamsin', 'uncommon and earthy; fits a stubborn, practical character.'],
    ],
  ];
  const set = pick(sets, seedOf(cast.join('|') + new Date().getDate()));
  const lines = ['A few names that sit in the same key without echoing your existing cast:'];
  lines.push('');
  lines.push(bullets(set.map(([name, note]) => `${name} — ${note}`)));
  if (cast.length) {
    lines.push('');
    lines.push(`Your current cast starts with ${cast.join(', ')}. Avoid repeating initials or ending sounds; it keeps readers from confusing people in dialogue.`);
  }
  return lines.join('\n');
}

function replyTitles(hints?: ChatHints): string {
  const thread = hints?.threads[0]?.title;
  const place = hints?.places[0];
  const ideas = [
    thread ? `The weight falls on “${thread}” — put it at the top and cut everything else.` : 'Use the concrete noun already in your first chapter; titles this early should be objects, not moods.',
    place ? `A title built on ${place}, plus one active verb, tells the reader where they are and what is at stake.` : 'Pair one place word with one verb of consequence (returns, burns, keeps, breaks).',
    'A two-word title that withholds just enough: an article and a noun, nothing abstract.',
    'Or name the mystery itself and let the book answer it.',
  ];
  return ['Title directions:', '', bullets(ideas), '', 'Say the title out loud after your last paragraph — if it re-colours the ending, it is working.'].join('\n');
}

function replyOutline(req: ChatRequest, hints?: ChatHints): string {
  const titles = hints?.chapterTitles ?? [];
  const lead = hints?.characters[0]?.name ?? 'Your protagonist';
  const lines = ['A working structure you can test against what you already have:'];
  lines.push('');
  const steps = [
    `Setup — ${lead}'s ordinary life plus the disturbance. Ask: what is the first image the reader should remember?`,
    'Dilemma — the door closes behind them. They act, and the action makes things worse.',
    'Midpoint reversal — something is revealed that changes what the story is about, not just what happens.',
    'Pressure — allies fail or complicate things; each attempt costs more than the last.',
    'Crisis — the hardest choice, between two things they cannot both have.',
    'Climax and after — resolve the central thread, leave one image that mirrors the opening.',
  ];
  lines.push(bullets(steps.map((s, i) => `${titles[i] ? `[${titles[i]}] ` : ''}${s}`)));
  if (titles.length) {
    lines.push('');
    lines.push(`You currently have ${titles.length} section(s): ${titles.join(' → ')}. If a section does not serve one of the beats above, it is probably a scene that wants to be cut or merged.`);
  }
  return lines.join('\n');
}

function replyCraft(kind: string, topic: string, hints?: ChatHints): string {
  const lead = hints?.characters[0]?.name ?? 'your viewpoint character';
  const map: Record<string, string[]> = {
    dialogue: [
      'Give every speaker one verbal tell — a favourite contraction, a refusal to use names, a habit of answering questions with questions.',
      'Cut most speech tags that explain mood. If the line needs “angrily” to work, the words are not doing it yet.',
      'Break a long speech with what the listener does with their hands or eyes; let the pause carry pressure.',
      `Give ${lead} an answer she or he cannot say out loud, and let the other person respond to what is unspoken.`,
    ],
    description: [
      'Pick two senses per scene — usually sight plus one of sound, smell or touch — and cut the rest.',
      'Replace adjective stacks with one precise noun or verb. “Cold” is a label; “water welled through the seam of her boot” is a sensation.',
      'Anchor atmosphere to a character’s mood without naming the emotion: what they notice is the emotion.',
      'Aim for one image per paragraph that the reader could draw.',
    ],
    pacing: [
      'Long sentences slow the reader down; short ones quicken. Place short sentence after the turn, not before it.',
      'If a chapter drags, check whether the character wants something on every page. If not, add an obstacle or cut the scene.',
      'If a chapter feels rushed, expand the moment of decision — not the travel or the description.',
      'Vary paragraph length. A one-line paragraph is the closest thing prose has to a beat.',
    ],
    continuity: [
      'Keep the Continuity panel open while drafting: canon facts stay locked, and any contradiction is flagged for you to decide, never auto-corrected.',
      'When you find a conflict, ask whether the newer detail is a mistake or a development. If it is a development, record it as a new canon fact with the chapter as its source.',
      'Watch eye colour, handedness, names, distances and times of day — the details readers remember.',
    ],
    motivation: [
      'State the want as a verb phrase, then ask what the character believes will happen if they fail.',
      'Give a competing want: something they would keep if they could — comfort, loyalty, safety — that the main goal threatens.',
      'Let them make one choice that costs them, and the reader will believe the next one.',
    ],
    ending: [
      'Resolve the central question, then end as soon as possible: one image, one line of dialogue, at most one paragraph of aftermath.',
      'The best endings echo the opening without repeating it. What does the protagonist see now that they did not see before?',
      'Leave one thread slightly open, but not the one the book asked about.',
    ],
    theme: [
      'Name the question on the first page, by accident, in a small concrete way. Return to it three times without answering it. Answer it only with a choice.',
      'Pick one recurring image — water, light, a recurring object — and let its meaning change by the end.',
    ],
  };
  const items = map[kind] ?? [
    `Break it into one concrete next action for ${lead}.`,
    'Say who opposes that action and why they are not wrong.',
    'Decide what the reader should feel at the end of the next scene — then choose only the details that produce it.',
  ];
  return [`On ${topic}:`, '', bullets(items), '', 'If you want, ask me to apply this to the chapter as it stands and I will quote lines back to you.'].join('\n');
}

function replyStory(req: ChatRequest, hints: ChatHints | undefined, text: string): string {
  const msg = req.messages[req.messages.length - 1]?.content ?? '';
  const lower = msg.toLowerCase();
  const seed = seedOf(`${msg}|${req.messages.length}`);

  // Rewrite / proofread a pasted passage directly in chat (inline, never applied to the document).
  const asksEdit = /\b(rewrite|proofread|shorten|tighten|edit|improve)\b/i.test(lower);
  if (asksEdit) {
    const passage = quotedPassage(msg);
    if (passage) {
      const action = /proofread/i.test(lower)
        ? 'proofread'
        : /shorten|tighten/i.test(lower)
          ? 'shorten'
          : /improve|edit/i.test(lower)
            ? 'improve'
            : 'rewrite';
      const res = runLocalAction({
        action,
        text: passage,
        instruction: req.instruction ?? '',
        context: req.context,
        form: req.form,
      });
      if (res.suggestedText.trim()) {
        const head =
          action === 'proofread'
            ? 'Proofread version of the passage you quoted — copy it wherever you like. Chat never edits your manuscript.'
            : `Rewritten passage (${action}) for review. Nothing has been changed in the chapter.`;
        return [head, '', res.suggestedText, '', res.notes.length ? `Notes:\n${bullets(res.notes)}` : ''].filter(Boolean).join('\n');
      }
    }
  }

  if (/^(hi|hello|hey|yo|good (morning|afternoon|evening))\b/i.test(msg.trim()) && msg.trim().length < 24) {
    const name = hints?.chapterTitle ? `“${hints.chapterTitle}”` : 'your manuscript';
    return `Hello. I am right here with you in ${name}. Tell me what you are working on — I can help you find what happens next, test a scene, pressure-test a motivation, or talk through a line that is not landing.`;

  }
  if (/what can you do|how can you help|what do you do|^help[\s!?.]*$/i.test(lower)) {
    return [
      'I am a writing collaborator that can talk with you about your book. Nothing I say here touches the manuscript — everything is advisory.',
      '',
      bullets([
        'Ask “what happens next?” or “I am stuck” for concrete scene directions drawn from your story bible.',
        'Ask “is this chapter working?” for an evidence-based read on tension, sensory detail and dialogue.',
        'Ask about dialogue, pacing, description, motivation, endings or themes for craft guidance.',
        'Paste a passage in quotes and ask me to rewrite, shorten or proofread it — I will show the revision in chat only.',
        'Ask for character names, titles, twists or a story outline.',
      ]),
      '',
      'To change the prose itself, use the Actions tab: every suggested edit opens as an editable preview before you apply it.',
    ].join('\n');
  }
  if (/stuck|what (should|happens|could happen|comes|do i write) next|next (chapter|scene|part)|where (do|should) i (go|take)|what now|can'?t (write|continue|move)|block(ed)?\b/i.test(lower)) {
    return replyWhatNext(hints, text);
  }
  if (/\b(names?|what (should|do) i (call|name))\b/i.test(lower)) {
    return replyNames(hints);
  }
  if (/\b(title|call the (book|story|novel|essay))\b/i.test(lower)) {
    return replyTitles(hints);
  }
  if (/\b(outline|structure|three[- ]act|\bacts?\b|\bbeats?\b|plot (my|the) (book|novel|story)|plan (the|my) (book|novel|story))\b/i.test(lower)) {
    return replyOutline(req, hints);
  }
  if (/\b(twist|complication|surprise|what if|brainstorm)\b|give me (some )?ideas|ideas? for (the )?(next|plot|scene|chapter|story|book)/i.test(lower)) {
    return replyTwist(hints);
  }
  if (/\b(feedback|critique|thoughts on|what do you think|how is (this|my|the) (chapter|scene|writing|opening)|is (this|this chapter|this scene|the chapter|the scene|it) (working|any good|too))\b/i.test(lower)) {
    return replyFeedback(req, hints, text);
  }
  const craft: [RegExp, string][] = [
    [/dialogue|conversation|banter|voice|subtext/i, 'dialogue'],
    [/describ|atmosphere|sensory|setting|purple prose|imagery|smell|sight/i, 'description'],
    [/pacing|too slow|too fast|drag|bogged|middle|momentum/i, 'pacing'],
    [/continuity|contradict|inconsisten|canon|timeline|plot hole|plothole/i, 'continuity'],
    [/motivation|why would|believable|stakes?/i, 'motivation'],
    [/ending|end the|finale|climax|resolve/i, 'ending'],
    [/theme|motif|meaning|symbol/i, 'theme'],
  ];
  for (const [re, kind] of craft) {
    if (re.test(lower)) return replyCraft(kind, topicOf(msg), hints);
  }
  if (/^(thanks|thank you|great|ok|okay|cool)\b/i.test(msg.trim())) {
    return 'Any time. I am here whenever you want to talk a scene through.';
  }

  // Generic but grounded: reflect the request and offer three concrete starting points from their world.
  const anchors = storyAnchors(hints);
  const lines: string[] = [];
  lines.push(`Let’s talk through ${topicOf(msg)}.`);
  lines.push('');
  const ideas = [
    anchors.length
      ? `Start from what is already on the page: ${anchors.join(', ')}. Which of those is under the most pressure right now?`
      : 'Start from the want on the page right now: who wants something, and what is in the way?',
    'Ask the question in the smallest possible scene: two people, one room, one thing that cannot be unsaid.',
    'Write one bad paragraph, not a good one. We can diagnose a real draft far better than an idea.',
  ];
  lines.push(bullets(ideas));
  lines.push('');
  lines.push(pick([
    'Tell me a little more — what is the scene you keep circling? — and I will get more specific.',
    'If you give me the next beat you have in mind, even roughly, I can help you stress-test it.',
    'Say more about the character at the centre of it, and we can test whether the motivation holds.',
  ], seed));
  return lines.join('\n');
}

export function runLocalChat(req: ChatRequest, hints?: ChatHints): { text: string; provider: 'local' } {
  const last = [...req.messages].reverse().find((m) => m.role === 'user');
  if (!last || !last.content.trim()) {
    return {
      text: 'Write something to me — a question about your story, a scene you are stuck on, or a passage you want a second pair of eyes on.',
      provider: 'local',
    };
  }
  const text = req.text ?? '';
  return { text: replyStory(req, hints ?? req.hints, text), provider: 'local' };
}

export type { ChatTurn };
