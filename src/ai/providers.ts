import type { AiBackend, AiRequest, AiResult, AiStatus, ChatRequest, Settings, SuggestionOperation } from '../types';
import { runLocalChat } from '../lib/ai/chat';
import { runLocalAction } from '../lib/ai/local';
import { prepareTextForCloud } from '../lib/ai/prompts';
import {
  apiKeyOf,
  backendMeta,
  backendOf,
  directAction,
  directChat,
  directReady,
  missingRequirement,
  modelOf,
  type DirectChatHooks,
} from './direct';

export interface AIProvider {
  id: 'local' | 'cloud';
  generate(request: AiRequest, settings: Settings): Promise<AiResult>;
}

const PROXY_LABEL: Record<string, string> = {
  gemini: 'Google Gemini',
  groq: 'Groq',
  openrouter: 'OpenRouter',
  'openai-compatible': 'OpenAI-compatible endpoint',
};

/** True when the selected "cloud" mode can actually run: a ready direct provider or a configured server proxy. */
export function cloudReady(settings: Settings, aiStatus: AiStatus): boolean {
  const backend = backendOf(settings.ai);
  if (backend === 'proxy') return aiStatus.configured;
  return directReady(settings.ai);
}

export function activeProvider(settings: Settings, aiStatus: AiStatus): 'local' | 'cloud' {
  return settings.ai.provider === 'cloud' && cloudReady(settings, aiStatus) ? 'cloud' : 'local';
}

export interface EngineInfo {
  active: 'local' | 'cloud';
  backend: AiBackend;
  backendLabel: string;
  model: string;
  keyless: boolean;
  /** Set when Smart AI is selected but cannot run yet (missing key, missing base URL, unconfigured proxy). */
  issue: string | null;
}

export function engineInfo(settings: Settings, aiStatus: AiStatus): EngineInfo {
  const ai = settings.ai;
  const backend = backendOf(ai);
  const active = activeProvider(settings, aiStatus);
  if (backend === 'proxy') {
    const model = ai.model || aiStatus.models[0] || aiStatus.provider || 'server default';
    return {
      active,
      backend,
      backendLabel: aiStatus.provider ? `Server proxy (${PROXY_LABEL[aiStatus.provider] ?? aiStatus.provider})` : 'Server proxy',
      model,
      keyless: false,
      issue:
        ai.provider === 'cloud' && !aiStatus.configured
          ? 'Server proxy is not configured. Pick a free AI provider in AI settings, or add keys to the server .env.'
          : null,
    };
  }
  const meta = backendMeta(backend);
  const key = apiKeyOf(ai);
  const model = modelOf(ai);
  const keyless = backend === 'pollinations' && !key;
  const issue = ai.provider === 'cloud' && active === 'local' ? missingRequirement(ai) : null;
  return {
    active,
    backend,
    backendLabel: backend === 'pollinations' && !key ? 'Pollinations (free shared)' : meta.label,
    model,
    keyless,
    issue,
  };
}

const NOTE_ACTIONS = new Set(['critique', 'analyze', 'brainstorm']);

function operationFor(action: string): SuggestionOperation {
  if (action === 'continue') return 'append-after';
  if (NOTE_ACTIONS.has(action)) return 'note';
  return 'replace';
}

export const localProvider: AIProvider = {
  id: 'local',
  async generate(request) {
    return runLocalAction(request);
  },
};

export const cloudProvider: AIProvider = {
  id: 'cloud',
  async generate(request, settings) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 60000);
    let res: Response;
    try {
      res = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          action: request.action,
          text: prepareTextForCloud(request.action, request.text),
          instruction: request.instruction,
          style: request.style,
          focus: request.focus,
          context: request.context,
          form: request.form,
          model: settings.ai.model || undefined,
          customInstructions: settings.ai.customInstructions,
          temperature: settings.ai.temperature,
          preserveVoice: settings.ai.preserveVoice,
        }),
      });
    } catch (err) {
      window.clearTimeout(timer);
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new Error('The cloud assistant timed out after 60 seconds. Your writing is untouched — try again or use the offline engine.');
      }
      throw new Error('Could not reach the AI proxy. Check your connection or switch to the offline engine in Settings.');
    }
    window.clearTimeout(timer);

    let data: Record<string, unknown> = {};
    try {
      data = (await res.json()) as Record<string, unknown>;
    } catch {
      data = {};
    }
    if (!res.ok) {
      const message =
        (typeof data.error === 'string' && data.error) ||
        (typeof data.hint === 'string' && data.hint) ||
        `Cloud AI request failed (${res.status}).`;
      throw new Error(message);
    }

    const action = request.action;
    const operation =
      data.operation === 'replace' || data.operation === 'append-after' || data.operation === 'note'
        ? (data.operation as SuggestionOperation)
        : operationFor(action);
    const suggestedText = typeof data.suggestedText === 'string' ? data.suggestedText : '';
    const notes = Array.isArray(data.notes)
      ? data.notes.filter((n): n is string => typeof n === 'string').slice(0, 24)
      : [];
    const summary = typeof data.summary === 'string' && data.summary.trim() ? data.summary : 'Cloud suggestion ready for review.';
    return {
      suggestedText,
      notes,
      summary,
      operation,
      provider: 'cloud',
      model: typeof data.model === 'string' ? data.model : settings.ai.model || undefined,
    };
  },
};

export async function runAssistant(request: AiRequest, settings: Settings, aiStatus: AiStatus): Promise<AiResult> {
  if (activeProvider(settings, aiStatus) === 'local') {
    return localProvider.generate(request, settings);
  }
  if (backendOf(settings.ai) === 'proxy') {
    return cloudProvider.generate(request, settings);
  }
  return directAction(request, settings.ai);
}

export interface ChatReply {
  content: string;
  provider: 'local' | 'cloud';
  model?: string;
}

async function proxyChat(request: ChatRequest, settings: Settings): Promise<ChatReply> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 70000);
  let res: Response;
  try {
    res = await fetch('/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        kind: 'chat',
        messages: request.messages.slice(-16),
        context: (request.context || '').slice(0, 8000),
        text: (request.text || '').slice(-14000),
        model: settings.ai.model || undefined,
        customInstructions: settings.ai.customInstructions,
        temperature: settings.ai.temperature,
      }),
    });
  } catch (err) {
    window.clearTimeout(timer);
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('The cloud assistant took too long to reply. Nothing in your manuscript was touched — try again or switch to the offline engine in Settings.');
    }
    throw new Error('Could not reach the AI proxy. Check the server connection, or switch to the offline engine in Settings.');
  }
  window.clearTimeout(timer);
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }
  if (!res.ok) {
    const message =
      (typeof data.error === 'string' && data.error) ||
      (typeof data.hint === 'string' && data.hint) ||
      `Cloud AI request failed (${res.status}).`;
    throw new Error(message);
  }
  if (typeof data.message !== 'string' || !data.message.trim()) {
    throw new Error('The cloud model returned an empty reply. Try again or use the offline engine.');
  }
  return {
    content: data.message.trim(),
    provider: 'cloud',
    model: typeof data.model === 'string' ? data.model : settings.ai.model || undefined,
  };
}

export async function runChat(
  request: ChatRequest,
  settings: Settings,
  aiStatus: AiStatus,
  hooks?: DirectChatHooks,
): Promise<ChatReply> {
  if (activeProvider(settings, aiStatus) === 'local') {
    const res = runLocalChat(request, request.hints);
    return { content: res.text, provider: 'local' };
  }
  if (backendOf(settings.ai) === 'proxy') {
    return proxyChat(request, settings);
  }
  const reply = await directChat(request, settings.ai, hooks);
  return { content: reply.content, provider: 'cloud', model: reply.model };
}
