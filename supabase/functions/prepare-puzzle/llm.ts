export type JsonRequest = {
  system: string;
  prompt: string;
  schemaName: string;
  schema: Record<string, unknown>;
};

export async function completePuzzleJson<T>(request: JsonRequest): Promise<T> {
  const provider = Deno.env.get('LLM_PROVIDER') ?? 'anthropic';
  if (provider === 'openai') return completeOpenAiJson<T>(request);
  if (provider !== 'anthropic') throw new Error(`Unsupported LLM provider: ${provider}`);

  try {
    return await completeAnthropicJson<T>(request);
  } catch (error) {
    if (!Deno.env.get('OPENAI_API_KEY')) throw error;
    console.warn('Anthropic puzzle generation failed; using configured OpenAI fallback.', error);
    return completeOpenAiJson<T>(request);
  }
}

async function completeAnthropicJson<T>(request: JsonRequest): Promise<T> {
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!apiKey) throw new Error('Anthropic is not configured');
  const workspaceId = Deno.env.get('ANTHROPIC_WORKSPACE_ID');
  if (!workspaceId) throw new Error('Anthropic workspace is not configured');
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'anthropic-version': '2026-10-21',
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-workspace-id': workspaceId,
    },
    signal: AbortSignal.timeout(60_000),
    body: JSON.stringify({
      model: Deno.env.get('LLM_MODEL') ?? 'claude-haiku-5-5',
      max_tokens: 2_000,
      thinking: { type: 'adaptive' },
      system: request.system,
      messages: [{ role: 'user', content: request.prompt }],
      output_config: {
        effort: Deno.env.get('LLM_EFFORT') ?? 'medium',
        format: {
          type: 'json_schema',
          schema: sanitizeAnthropicSchema(request.schema),
        },
      },
    }),
  });
  if (!response.ok) throw new Error(`Anthropic generation failed: ${response.status}`);
  const payload = await response.json();
  if (payload.stop_reason === 'refusal') {
    throw new Error('Anthropic refused puzzle generation');
  }
  const content = payload.content
    ?.filter((block: { type?: string }) => block.type === 'text')
    .map((block: { text?: string }) => block.text)
    .find((text: string | undefined) => typeof text === 'string');
  if (!content) throw new Error('Anthropic returned no puzzle content');
  return JSON.parse(content) as T;
}

async function completeOpenAiJson<T>(request: JsonRequest): Promise<T> {
  const apiKey = Deno.env.get('OPENAI_API_KEY');
  if (!apiKey) throw new Error('OpenAI is not configured');
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(60_000),
    body: JSON.stringify({
      model: Deno.env.get('OPENAI_MODEL') ?? 'gpt-6.1-terra',
      messages: [
        { role: 'system', content: request.system },
        { role: 'user', content: request.prompt },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: request.schemaName,
          strict: true,
          schema: request.schema,
        },
      },
    }),
  });
  if (!response.ok) throw new Error(`OpenAI generation failed: ${response.status}`);
  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new Error('OpenAI returned no puzzle content');
  return JSON.parse(content) as T;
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
