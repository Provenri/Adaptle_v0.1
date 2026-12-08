import { Buffer } from 'node:buffer';

import { optionalEnv, requireEnv } from './env.js';
import { fetchJson } from './http.js';

/**
 * Minimal provider-agnostic LLM interface. Swapping providers (e.g. back to
 * Gemini) only requires a new factory in this file.
 */
export interface LlmJsonClient {
  /** Runs a text or multimodal prompt and returns schema-constrained JSON. */
  completeJson(options: {
    system: string;
    prompt: string;
    schemaName: string;
    jsonSchema: Record<string, unknown>;
    effort?: 'low' | 'medium' | 'high' | 'max';
    images?: readonly {
      bytes: Uint8Array;
      mediaType: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
    }[];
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
    async completeJson({ system, prompt, jsonSchema, effort: callEffort, images }) {
      const response = await fetchJson<AnthropicMessageResponse>(
        'https://api.anthropic.com/v1/messages',
        {
          method: 'POST',
          headers: {
            'x-api-key': apiKey,
            'anthropic-version': '2026-10-21',
            'anthropic-workspace-id': workspaceId,
          },
          body: buildAnthropicJsonBody({
            model,
            system,
            prompt,
            effort: callEffort ?? effort,
            images,
            jsonSchema,
          }),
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
    async completeJson({
      system,
      prompt,
      schemaName,
      jsonSchema,
      effort,
      images,
    }) {
      const response = await fetchJson<OpenAiChatResponse>(
        'https://api.openai.com/v1/chat/completions',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}` },
          body: buildOpenAiJsonBody({
            model,
            system,
            prompt,
            schemaName,
            jsonSchema,
            effort,
            images,
          }),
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

export function buildAnthropicJsonBody(options: {
  model: string;
  system: string;
  prompt: string;
  effort: string;
  jsonSchema: Record<string, unknown>;
  images?: readonly {
    bytes: Uint8Array;
    mediaType: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
  }[];
}): Record<string, unknown> {
  const content = options.images?.length
    ? [
        ...options.images.map((image) => ({
          type: 'image',
          source: {
            type: 'base64',
            media_type: image.mediaType,
            data: Buffer.from(image.bytes).toString('base64'),
          },
        })),
        { type: 'text', text: options.prompt },
      ]
    : options.prompt;
  return {
    model: options.model,
    max_tokens: 2_000,
    thinking: { type: 'adaptive' },
    system: options.system,
    messages: [{ role: 'user', content }],
    output_config: {
      effort: options.effort,
      format: {
        type: 'json_schema',
        schema: sanitizeAnthropicSchema(options.jsonSchema),
      },
    },
  };
}

export function buildOpenAiJsonBody(options: {
  model: string;
  system: string;
  prompt: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  effort?: 'low' | 'medium' | 'high' | 'max';
  images?: readonly {
    bytes: Uint8Array;
    mediaType: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
  }[];
}): Record<string, unknown> {
  const content = options.images?.length
    ? [
        { type: 'text', text: options.prompt },
        ...options.images.map((image) => ({
          type: 'image_url',
          image_url: {
            url: `data:${image.mediaType};base64,${Buffer.from(image.bytes).toString('base64')}`,
          },
        })),
      ]
    : options.prompt;
  return {
    model: options.model,
    ...(options.effort ? { reasoning_effort: options.effort } : {}),
    messages: [
      { role: 'system', content: options.system },
      { role: 'user', content },
    ],
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: options.schemaName,
        strict: true,
        schema: options.jsonSchema,
      },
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
      key === 'maxItems' ||
      key === 'minimum' ||
      key === 'maximum'
    ) continue;
    sanitized[key] = sanitizeAnthropicSchema(child);
  }
  return sanitized;
}
