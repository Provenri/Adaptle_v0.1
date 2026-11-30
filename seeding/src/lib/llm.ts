import { optionalEnv, requireEnv } from './env.js';
import { fetchJson } from './http.js';

/**
 * Minimal provider-agnostic LLM interface. Swapping providers (e.g. back to
 * Gemini) only requires a new factory in this file.
 */
export interface LlmJsonClient {
  /** Runs a prompt and returns schema-constrained JSON. */
  completeJson(options: {
    system: string;
    prompt: string;
    schemaName: string;
    jsonSchema: Record<string, unknown>;
  }): Promise<unknown>;
  readonly model: string;
}

interface OpenAiChatResponse {
  choices?: { message?: { content?: string | null; refusal?: string | null } }[];
}

type AnthropicMessageResponse = {
  content?: Array<{ type?: string; text?: string }>;
  stop_reason?: string;
};

export function createLlmClient(): LlmJsonClient {
  return optionalEnv('LLM_PROVIDER', 'anthropic') === 'openai'
    ? createOpenAiClient()
    : createAnthropicClient();
}

function createAnthropicClient(): LlmJsonClient {
  const apiKey = requireEnv('ANTHROPIC_API_KEY');
  const workspaceId = requireEnv('ANTHROPIC_WORKSPACE_ID');
  const model = optionalEnv('LLM_MODEL', 'claude-haiku-5-5');
  const effort = optionalEnv('LLM_EFFORT', 'medium');

  return {
    model,
    async completeJson({ system, prompt, jsonSchema }) {
      const response = await fetchJson<AnthropicMessageResponse>(
        'https://api.anthropic.com/v1/messages',
        {
          method: 'POST',
          headers: {
            'x-api-key': apiKey,
            'anthropic-version': '2026-10-21',
            'anthropic-workspace-id': workspaceId,
          },
          body: {
            model,
            max_tokens: 2_000,
            thinking: { type: 'adaptive' },
            system,
            messages: [{ role: 'user', content: prompt }],
            output_config: {
              effort,
              format: {
                type: 'json_schema',
                schema: sanitizeAnthropicSchema(jsonSchema),
              },
            },
          },
          retries: 4,
          retryDelayMs: 3_000,
        }
      );
      if (response?.stop_reason === 'refusal') {
        throw new Error('LLM refused the request');
      }
      const content = response?.content
        ?.filter((block) => block.type === 'text')
        .map((block) => block.text)
        .find((text) => typeof text === 'string');
      if (!content) throw new Error('LLM returned no text content.');
      return JSON.parse(content);
    },
  };
}

export function createOpenAiClient(): LlmJsonClient {
  const apiKey = requireEnv('OPENAI_API_KEY');
  const model = optionalEnv('OPENAI_MODEL', 'gpt-6.1-terra');

  return {
    model,
    async completeJson({ system, prompt, schemaName, jsonSchema }) {
      const response = await fetchJson<OpenAiChatResponse>(
        'https://api.openai.com/v1/chat/completions',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}` },
          body: {
            model,
            messages: [
              { role: 'system', content: system },
              { role: 'user', content: prompt },
            ],
            response_format: {
              type: 'json_schema',
              json_schema: { name: schemaName, strict: true, schema: jsonSchema },
            },
          },
          retries: 4,
          retryDelayMs: 3_000,
        }
      );

      const message = response?.choices?.[0]?.message;
      if (!message || message.refusal) {
        throw new Error(`LLM refused or returned no message: ${message?.refusal ?? 'empty'}`);
      }
      if (!message.content) throw new Error('LLM returned empty content.');
      return JSON.parse(message.content);
    },
  };
}

function sanitizeAnthropicSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeAnthropicSchema);
  if (!value || typeof value !== 'object') return value;
  const sanitized: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (
      key === 'maxLength' ||
      key === 'minLength' ||
      key === 'minItems' ||
      key === 'maxItems'
    ) continue;
    sanitized[key] = sanitizeAnthropicSchema(child);
  }
  return sanitized;
}
