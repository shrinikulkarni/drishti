// src/llmAdapter.ts
// LLM provider abstraction — Drishti core talks only to this interface.
// Supported providers: anthropic, openai, groq, mistral, ollama, gemini

// ─── Shared types ─────────────────────────────────────────────────────────────

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface StreamChunk {
  text: string;
  done: boolean;
}

export interface LLMAdapter {
  /** Stream a chat completion, calling onToken for each text chunk */
  streamChat(
    messages: ChatMessage[],
    systemPrompt: string,
    onToken: (token: string) => void
  ): Promise<string>;

  /** Provider name for display */
  readonly providerName: string;

  /** Model name for display */
  readonly modelName: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function sanitize(value: string | undefined | null): string {
  return (value ?? '').trim();
}

function maskKeyPrefix(apiKey: string): string {
  if (!apiKey) return '<missing>';
  return apiKey.slice(0, 10);
}

function requireApiKey(provider: string, apiKey: string): void {
  if (!apiKey) {
    throw new Error(
      `LLM API key is missing for provider "${provider}". Check your .env and config mapping.`
    );
  }
}

function validateAnthropicKey(apiKey: string): void {
  if (!apiKey) {
    throw new Error('Anthropic API key is missing.');
  }

  if (!apiKey.startsWith('sk-ant-')) {
    throw new Error(
      `Anthropic API key format looks wrong. Expected prefix "sk-ant-", got "${maskKeyPrefix(apiKey)}..."`
    );
  }
}

// ─── Anthropic adapter ────────────────────────────────────────────────────────

class AnthropicAdapter implements LLMAdapter {
  readonly providerName = 'Anthropic';
  readonly modelName: string;
  private apiKey: string;

  constructor(apiKey: string, model: string) {
    this.apiKey = sanitize(apiKey);
    this.modelName = sanitize(model);
  }

  async streamChat(
    messages: ChatMessage[],
    systemPrompt: string,
    onToken: (token: string) => void
  ): Promise<string> {
    validateAnthropicKey(this.apiKey);

    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    const client = new Anthropic({ apiKey: this.apiKey });

    try {
      const stream = await client.messages.stream({
        model: this.modelName,
        max_tokens: 2048,
        system: systemPrompt,
        messages: messages
          .filter((m) => m.role !== 'system')
          .map((m) => ({
            role: m.role as 'user' | 'assistant',
            content: m.content,
          })),
      });

      let answer = '';
      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          answer += event.delta.text;
          onToken(event.delta.text);
        }
      }
      return answer;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Anthropic request failed. model="${this.modelName}", keyPrefix="${maskKeyPrefix(this.apiKey)}...", error="${message}"`
      );
    }
  }
}

// ─── OpenAI adapter (also works for Groq, Mistral, any OpenAI-compatible API) ─

class OpenAICompatibleAdapter implements LLMAdapter {
  readonly providerName: string;
  readonly modelName: string;
  private apiKey: string;
  private baseURL: string;

  constructor(apiKey: string, model: string, providerName: string, baseURL: string) {
    this.apiKey = sanitize(apiKey);
    this.modelName = sanitize(model);
    this.providerName = providerName;
    this.baseURL = sanitize(baseURL);
  }

  async streamChat(
    messages: ChatMessage[],
    systemPrompt: string,
    onToken: (token: string) => void
  ): Promise<string> {
    const allMessages = [
      { role: 'system' as const, content: systemPrompt },
      ...messages.filter((m) => m.role !== 'system').map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
      })),
    ];

    const res = await fetch(`${this.baseURL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: this.modelName,
        messages: allMessages,
        max_tokens: 2048,
        stream: true,
      }),
    });

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`${this.providerName} API error ${res.status}: ${err}`);
    }

    const reader = res.body?.getReader();
    if (!reader) throw new Error('No response body');

    const decoder = new TextDecoder();
    let answer = '';
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed === 'data: [DONE]') continue;
        if (!trimmed.startsWith('data: ')) continue;

        try {
          const json = JSON.parse(trimmed.slice(6));
          const text = json.choices?.[0]?.delta?.content ?? '';
          if (text) {
            answer += text;
            onToken(text);
          }
        } catch {
          // skip malformed chunks
        }
      }
    }

    return answer;
  }
}

// ─── Gemini adapter ───────────────────────────────────────────────────────────

class GeminiAdapter implements LLMAdapter {
  readonly providerName = 'Google Gemini';
  readonly modelName: string;
  private apiKey: string;

  constructor(apiKey: string, model: string) {
    this.apiKey = sanitize(apiKey);
    this.modelName = sanitize(model);
  }

  async streamChat(
    messages: ChatMessage[],
    systemPrompt: string,
    onToken: (token: string) => void
  ): Promise<string> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.modelName}:streamGenerateContent?alt=sse&key=${this.apiKey}`;

    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: { maxOutputTokens: 2048 },
      }),
    });

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Gemini API error ${res.status}: ${err}`);
    }

    const reader = res.body?.getReader();
    if (!reader) throw new Error('No response body');

    const decoder = new TextDecoder();
    let answer = '';
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data: ')) continue;
        try {
          const json = JSON.parse(trimmed.slice(6));
          const text = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
          if (text) {
            answer += text;
            onToken(text);
          }
        } catch {
          // skip malformed chunks
        }
      }
    }

    return answer;
  }
}

// ─── Factory ──────────────────────────────────────────────────────────────────

export interface LLMConfig {
  provider: string;
  model: string;
  apiKey: string;
  baseURL?: string;
}

export function createLLMAdapter(config: LLMConfig): LLMAdapter {
  const provider = sanitize(config.provider).toLowerCase();
  const model = sanitize(config.model);
  const apiKey = sanitize(config.apiKey);
  const baseURL = sanitize(config.baseURL);

  console.log('Adapter config:');
  console.log('provider:', provider);
  console.log('model:', model);
  console.log('apiKey present:', !!apiKey);
  console.log('apiKey prefix:', maskKeyPrefix(apiKey));

  switch (provider) {
    case 'anthropic':
      requireApiKey(provider, apiKey);
      return new AnthropicAdapter(apiKey, model);

    case 'openai':
      requireApiKey(provider, apiKey);
      return new OpenAICompatibleAdapter(
        apiKey,
        model,
        'OpenAI',
        baseURL || 'https://api.openai.com/v1'
      );

    case 'groq':
      requireApiKey(provider, apiKey);
      return new OpenAICompatibleAdapter(
        apiKey,
        model,
        'Groq',
        baseURL || 'https://api.groq.com/openai/v1'
      );

    case 'mistral':
      requireApiKey(provider, apiKey);
      return new OpenAICompatibleAdapter(
        apiKey,
        model,
        'Mistral',
        baseURL || 'https://api.mistral.ai/v1'
      );

    case 'ollama':
      return new OpenAICompatibleAdapter(
        '',
        model,
        'Ollama',
        baseURL || 'http://localhost:11434/v1'
      );

    case 'gemini':
      requireApiKey(provider, apiKey);
      return new GeminiAdapter(apiKey, model);

    default:
      throw new Error(
        `Unknown LLM provider: "${provider}". Supported: anthropic, openai, groq, mistral, ollama, gemini`
      );
  }
}