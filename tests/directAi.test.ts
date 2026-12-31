import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiSettings, AiStatus, ChatRequest, Settings } from '../src/types';
import {
  AiEngineError,
  directAction,
  directChat,
  directReady,
  fetchBackendModels,
  missingRequirement,
  modelOf,
  normalizeBaseUrl,
  testConnection,
} from '../src/ai/direct';
import { activeProvider, engineInfo } from '../src/ai/providers';

const mem = vi.hoisted(() => ({ kv: new Map<string, unknown>() }));

vi.mock('../src/db/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/db/db')>();
  return {
    ...actual,
    idbGet: async (store: string, key: string) => (store === 'kv' ? mem.kv.get(key) : undefined),
    idbPut: async (store: string, value: unknown) => {
      if (store === 'kv') mem.kv.set((value as { key: string }).key, value);
    },
    idbGetAll: async () => [],
    idbPutMany: async () => {},
    idbDelete: async () => {},
    idbDeleteByProject: async () => {},
    idbGetByProject: async () => [],
  };
});

import { DEFAULT_SETTINGS, exportBackup, importBackup, loadSettings, normalizeAiSettings, type BackupFile } from '../src/db/repository';

const OFFLINE_STATUS: AiStatus = { configured: false, provider: null, models: [] };

function ai(patch: Partial<AiSettings>): AiSettings {
  return { ...DEFAULT_SETTINGS.ai, apiKeys: {}, ...patch };
}

function settingsWith(patch: Partial<AiSettings>, provider: 'local' | 'cloud' = 'cloud'): Settings {
  return { ...DEFAULT_SETTINGS, ai: ai({ provider, ...patch }) };
}

function makeResponse(opts: { status?: number; body?: string; contentType?: string } = {}): Response {
  const status = opts.status ?? 200;
  const headers: Record<string, string> = { 'content-type': opts.contentType ?? 'application/json' };
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
    body: null,
    text: async () => opts.body ?? '',
    json: async () => JSON.parse(opts.body ?? '{}'),
  } as unknown as Response;
}

function sseResponse(lines: string[]): Response {
  return makeResponse({
    contentType: 'text/event-stream',
    body: lines.map((l) => `data: ${l}\n\n`).join(''),
  });
}

const chatRequest: ChatRequest = {
  messages: [{ role: 'user', content: 'Give me a twist for the lighthouse scene.' }],
  context: 'Elias keeps a lantern that burns green.',
  text: 'The tide pulled back from the rocks.',
  form: 'Novel · Mystery',
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  mem.kv.clear();
});

describe('settings normalisation and engine selection', () => {
  it('upgrades legacy settings (no backend field) to the keyless smart AI default', () => {
    const legacy = { provider: 'local', apiKey: '', model: '' } as unknown as Partial<AiSettings>;
    const out = normalizeAiSettings(legacy);
    expect(out.provider).toBe('cloud');
    expect(out.backend).toBe('pollinations');
    expect(out.model).toBe('');
    expect(out.apiKeys).toEqual({});
  });

  it('keeps explicit local mode and sanitises keys and temperature', () => {
    const raw = {
      provider: 'local',
      backend: 'gemini',
      apiKeys: { gemini: '  AIza-secret  ', groq: '   ', bogus: 'nope' },
      temperature: 9,
      model: 'gemini-2.5-flash',
    } as unknown as Partial<AiSettings>;
    const out = normalizeAiSettings(raw);
    expect(out.provider).toBe('local');
    expect(out.backend).toBe('gemini');
    expect(out.apiKeys).toEqual({ gemini: 'AIza-secret' });
    expect(out.temperature).toBe(1.2);
    expect(out.model).toBe('gemini-2.5-flash');
  });

  it('exposes the selected engine, keyless state and missing requirements', () => {
    const status: AiStatus = { configured: false, provider: null, models: [] };
    const poll = settingsWith({});
    expect(activeProvider(poll, status)).toBe('cloud');
    const info = engineInfo(poll, status);
    expect(info.keyless).toBe(true);
    expect(info.backendLabel).toContain('Pollinations');
    expect(info.model).toBe('openai-fast');
    expect(info.issue).toBeNull();

    const noKey = settingsWith({ backend: 'gemini' });
    expect(directReady(noKey.ai)).toBe(false);
    expect(missingRequirement(noKey.ai)).toMatch(/free Google Gemini API key/i);
    expect(activeProvider(noKey, status)).toBe('local');
    const noKeyInfo = engineInfo(noKey, status);
    expect(noKeyInfo.issue).toMatch(/API key/i);

    const withKey = settingsWith({ backend: 'gemini', apiKeys: { gemini: 'AIza-test' } });
    expect(directReady(withKey.ai)).toBe(true);
    expect(activeProvider(withKey, status)).toBe('cloud');
    expect(modelOf(withKey.ai)).toBe('gemini-2.5-flash');
    expect(engineInfo(withKey, status).issue).toBeNull();

    const groq = settingsWith({ backend: 'groq', apiKeys: { groq: 'gsk_test' } });
    expect(modelOf(groq.ai)).toBe('openai/gpt-oss-120b');
    expect(activeProvider(groq, status)).toBe('cloud');

    const offline = settingsWith({ backend: 'gemini' }, 'local');
    expect(activeProvider(offline, status)).toBe('local');
    expect(engineInfo(offline, status).issue).toBeNull();

    const proxy = settingsWith({ backend: 'proxy' });
    expect(activeProvider(proxy, status)).toBe('local');
    expect(engineInfo(proxy, status).issue).toMatch(/proxy is not configured/i);
    expect(activeProvider(proxy, { configured: true, provider: 'gemini', models: [] })).toBe('cloud');
  });

  it('normalises custom endpoints', () => {
    expect(normalizeBaseUrl('localhost:11434/v1/')).toBe('http://localhost:11434/v1');
    expect(normalizeBaseUrl('api.example.com/v1/chat/completions')).toBe('https://api.example.com/v1');
    expect(directReady(ai({ backend: 'custom', baseUrl: 'http://localhost:11434/v1', model: 'llama3' }))).toBe(true);
    expect(directReady(ai({ backend: 'custom', baseUrl: '', model: 'llama3' }))).toBe(false);
  });
});

describe('backups never carry API keys', () => {
  it('strips keys on export and ignores keys from an imported file while keeping local keys', async () => {
    const localSettings: Settings = {
      ...DEFAULT_SETTINGS,
      ai: ai({ provider: 'cloud', backend: 'gemini', apiKeys: { gemini: 'AIza-local-secret' } }),
    };
    mem.kv.set('app-settings', { key: 'app-settings', value: localSettings });

    const backup = await exportBackup();
    expect(backup.settings.ai.apiKeys).toEqual({});
    expect(JSON.stringify(backup)).not.toContain('AIza-local-secret');

    const tampered: BackupFile = {
      ...backup,
      settings: { ...backup.settings, ai: { ...backup.settings.ai, backend: 'groq', apiKeys: { groq: 'gsk_from-file' } } },
    };
    await importBackup(tampered);
    const restored = await loadSettings();
    expect(restored.ai.backend).toBe('groq');
    expect(restored.ai.apiKeys).toEqual({ gemini: 'AIza-local-secret' });
    expect(JSON.stringify(restored.ai.apiKeys)).not.toContain('gsk_from-file');
  });
});

describe('directChat over OpenAI-compatible streams', () => {
  it('streams reasoning separately from the answer (Groq GPT-OSS style)', async () => {
    const fetchMock = vi.fn(async () =>
      sseResponse([
        JSON.stringify({ choices: [{ delta: { reasoning: 'First idea is a cliché. Try the lantern betraying him.' } }] }),
        JSON.stringify({ choices: [{ delta: { reasoning_content: ' Weigh three angles.' } }] }),
        JSON.stringify({ choices: [{ delta: { content: 'Have the lantern ' } }] }),
        JSON.stringify({ choices: [{ delta: { content: 'burn blue for someone else.' } }] }),
        '[DONE]',
      ]),
    );
    vi.stubGlobal('fetch', fetchMock);

    const deltas: string[] = [];
    const thoughts: string[] = [];
    const groqAi = ai({ backend: 'groq', apiKeys: { groq: 'gsk_test' }, temperature: 0.8 });
    const reply = await directChat(chatRequest, groqAi, {
      onDelta: (c) => deltas.push(c),
      onThinking: (c) => thoughts.push(c),
    });

    expect(reply).toEqual({ content: 'Have the lantern burn blue for someone else.', model: 'openai/gpt-oss-120b' });
    expect(deltas.join('')).toBe('Have the lantern burn blue for someone else.');
    expect(thoughts.join('')).toBe('First idea is a cliché. Try the lantern betraying him. Weigh three angles.');
    expect(thoughts.join('')).not.toContain('burn blue');

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer gsk_test');
    const body = JSON.parse(String(init.body)) as {
      model: string;
      stream: boolean;
      max_tokens: number;
      temperature: number;
      messages: { role: string; content: string }[];
    };
    expect(body.model).toBe('openai/gpt-oss-120b');
    expect(body.stream).toBe(true);
    expect(body.max_tokens).toBe(4096);
    expect(body.temperature).toBe(0.8);
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[0].content).toContain('THINK BEFORE YOU ANSWER');
    expect(body.messages[0].content).toContain('SPARK OF CREATIVITY');
    expect(body.messages[1].content).toContain('Elias keeps a lantern');
    expect(body.messages[1].content).toContain('Give me a twist');
  });

  it('calls Pollinations keyless with a fresh seed and no Authorization header', async () => {
    const fetchMock = vi.fn(async () =>
      makeResponse({
        body: JSON.stringify({ choices: [{ message: { content: 'Try making the storm answer her.' } }] }),
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const pollAi = ai({ provider: 'cloud', backend: 'pollinations', apiKeys: {} });
    const deltas: string[] = [];
    const reply = await directChat(chatRequest, pollAi, { onDelta: (c) => deltas.push(c) });
    expect(reply.content).toBe('Try making the storm answer her.');
    expect(reply.model).toBe('openai-fast');
    expect(deltas.join('')).toBe('Try making the storm answer her.');

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://text.pollinations.ai/openai');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
    const body = JSON.parse(String(init.body)) as { stream: boolean; seed?: number };
    expect(body.stream).toBe(true);
    expect(typeof body.seed).toBe('number');
  });
});

describe('free-tier handling', () => {
  it('auto-retries a Pollinations cooldown once and reports notices', async () => {
    vi.useFakeTimers();
    const limit = JSON.stringify({ error: { message: 'Too many requests. Retry after 1s', code: 'FREE_LIMIT' } });
    const ok = sseResponse([
      JSON.stringify({ choices: [{ delta: { content: 'Retried and ready.' } }] }),
      '[DONE]',
    ]);
    const fetchMock = vi.fn().mockResolvedValueOnce(makeResponse({ status: 402, body: limit })).mockResolvedValueOnce(ok);
    vi.stubGlobal('fetch', fetchMock);

    const notices: (string | null)[] = [];
    const pollAi = ai({ backend: 'pollinations', apiKeys: {} });
    const pending = directChat(chatRequest, pollAi, { onNotice: (m) => notices.push(m), onDelta: () => {} });
    await vi.advanceTimersByTimeAsync(2500);
    const reply = await pending;

    expect(reply.content).toBe('Retried and ready.');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(notices[0]).toMatch(/cooling down/i);
    expect(notices[1]).toBe('Retrying now…');
    expect(notices[notices.length - 1]).toBeNull();
  });

  it('gives a clear message when the cooldown is too long to wait', async () => {
    const limit = JSON.stringify({ error: { message: 'Too many requests. Retry after 60s', code: 'FREE_LIMIT' } });
    const fetchMock = vi.fn(async () => makeResponse({ status: 402, body: limit }));
    vi.stubGlobal('fetch', fetchMock);

    const pollAi = ai({ backend: 'pollinations', apiKeys: {} });
    await expect(directChat(chatRequest, pollAi)).rejects.toThrow(/1 reply every 45 seconds/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('explains rejected keys', async () => {
    const fetchMock = vi.fn(async () => makeResponse({ status: 401, body: JSON.stringify({ error: { message: 'Invalid API key' } }) }));
    vi.stubGlobal('fetch', fetchMock);
    const gemini = ai({ backend: 'gemini', apiKeys: { gemini: 'bad-key' } });
    await expect(directChat(chatRequest, gemini)).rejects.toMatchObject({ name: 'AiEngineError', status: 401 });
    await expect(directChat(chatRequest, gemini)).rejects.toThrow(/rejected the API key/i);
  });
});

describe('Gemini transport', () => {
  it('streams thought parts to onThinking but keeps them out of the answer', async () => {
    const fetchMock = vi.fn(async () =>
      sseResponse([
        JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Weighing three endings…', thought: true }] } }] }),
        JSON.stringify({ candidates: [{ content: { parts: [{ text: 'The lamp', }] } }] }),
        JSON.stringify({ candidates: [{ content: { parts: [{ text: ' goes dark.' }] }, finishReason: 'STOP' }] }),
      ]),
    );
    vi.stubGlobal('fetch', fetchMock);

    const deltas: string[] = [];
    const thoughts: string[] = [];
    const geminiAi = ai({ backend: 'gemini', apiKeys: { gemini: 'AIza-test' } });
    const reply = await directChat(chatRequest, geminiAi, {
      onDelta: (c) => deltas.push(c),
      onThinking: (c) => thoughts.push(c),
    });

    expect(reply).toEqual({ content: 'The lamp goes dark.', model: 'gemini-2.5-flash' });
    expect(deltas.join('')).toBe('The lamp goes dark.');
    expect(thoughts.join('')).toBe('Weighing three endings…');

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse&key=AIza-test',
    );
    expect(String(init.body)).not.toContain('responseMimeType');
  });

  it('runs JSON-mode actions with the creative-reasoning instructions', async () => {
    const payload = {
      candidates: [
        {
          content: {
            parts: [
              { text: 'Considering several twists first.', thought: true },
              {
                text: JSON.stringify({
                  suggestedText: '',
                  summary: 'Bold directions for the lighthouse.',
                  notes: [
                    'What if the lantern only burns for someone who has already died?',
                    'What if the keeper is the one being guided home?',
                  ],
                }),
              },
            ],
          },
        },
      ],
    };
    const fetchMock = vi.fn(async () => makeResponse({ body: JSON.stringify(payload) }));
    vi.stubGlobal('fetch', fetchMock);

    const geminiAi = ai({ backend: 'gemini', apiKeys: { gemini: 'AIza-test' } });
    const result = await directAction(
      {
        action: 'brainstorm',
        text: 'The tide pulled back from the rocks.',
        instruction: 'Complications for the next two chapters',
        context: 'Elias keeps a lantern that burns green.',
        form: 'Novel · Mystery',
      },
      geminiAi,
    );

    expect(result.provider).toBe('cloud');
    expect(result.operation).toBe('note');
    expect(result.suggestedText).toBe('');
    expect(result.notes).toHaveLength(2);
    expect(result.notes[0]).toContain('already died');

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=AIza-test',
    );
    const body = JSON.parse(String(init.body)) as {
      system_instruction: { parts: { text: string }[] };
      generationConfig: { responseMimeType: string; maxOutputTokens: number };
    };
    expect(body.generationConfig.responseMimeType).toBe('application/json');
    expect(body.generationConfig.maxOutputTokens).toBe(4096);
    expect(body.system_instruction.parts[0].text).toContain('THINK FIRST, THEN CREATE');
    expect(body.system_instruction.parts[0].text).toContain('counterintuitive');
  });
});

describe('actions over OpenAI-compatible endpoints', () => {
  it('retries without response_format when a provider rejects JSON mode', async () => {
    const good = JSON.stringify({
      choices: [
        {
          message: {
            content: JSON.stringify({
              suggestedText: 'The lantern guttered, then burned the colour of a bruise.',
              summary: 'Continued with a fresh image.',
              notes: ['No new canon introduced.'],
            }),
          },
        },
      ],
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(makeResponse({ status: 400, body: JSON.stringify({ error: { message: 'response_format json_object is not supported' } }) }))
      .mockResolvedValueOnce(makeResponse({ body: good }));
    vi.stubGlobal('fetch', fetchMock);

    const groqAi = ai({ backend: 'groq', apiKeys: { groq: 'gsk_test' } });
    const result = await directAction(
      {
        action: 'continue',
        text: 'The tide pulled back from the rocks.',
        instruction: '',
        context: 'Elias keeps a lantern that burns green.',
        form: 'Novel · Mystery',
      },
      groqAi,
    );
    expect(result.operation).toBe('append-after');
    expect(result.suggestedText).toBe('The lantern guttered, then burned the colour of a bruise.');
    expect(result.model).toBe('openai/gpt-oss-120b');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const first = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as Record<string, unknown>;
    const second = JSON.parse(String((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body)) as Record<string, unknown>;
    expect(first.response_format).toEqual({ type: 'json_object' });
    expect(second.response_format).toBeUndefined();
  });
});

describe('connection test and model listing', () => {
  it('tests a connection and lists free models', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(makeResponse({ body: JSON.stringify({ choices: [{ message: { content: 'OK' } }] }) }))
      .mockResolvedValueOnce(
        makeResponse({
          body: JSON.stringify({
            data: [{ id: 'meta-llama/llama-3.3-70b-instruct:free' }, { id: 'deepseek/deepseek-r1:free' }, { id: 'openai/gpt-4o' }],
          }),
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const openRouterAi = ai({ backend: 'openrouter', apiKeys: { openrouter: 'sk-or-test' } });
    const test = await testConnection(openRouterAi);
    expect(test.reply).toBe('OK');
    expect(test.model).toBe('meta-llama/llama-3.3-70b-instruct:free');
    expect(test.ms).toBeGreaterThanOrEqual(0);

    const models = await fetchBackendModels(openRouterAi);
    expect(models).toEqual(['meta-llama/llama-3.3-70b-instruct:free', 'deepseek/deepseek-r1:free']);

    await expect(fetchBackendModels(ai({ backend: 'openrouter', apiKeys: {} }))).rejects.toBeInstanceOf(AiEngineError);
  });

  it('filters Gemini models to usable text models', async () => {
    const fetchMock = vi.fn(async () =>
      makeResponse({
        body: JSON.stringify({
          models: [
            { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemma-3-27b', supportedGenerationMethods: ['generateContent'] },
          ],
        }),
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const models = await fetchBackendModels(ai({ backend: 'gemini', apiKeys: { gemini: 'AIza-test' } }));
    expect(models).toEqual(['gemini-2.5-flash', 'gemini-2.5-pro']);
  });
});
