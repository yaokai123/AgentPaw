export type ModelContextClass = 'standard' | 'million';

export interface ModelContextCapacity {
  provider: string;
  model: string;
  maxPromptTokens: number;
  contextClass: ModelContextClass;
  source: 'environment' | 'runner_option' | 'model_registry' | 'provider_fallback';
}

const DEFAULT_PROMPT_BUDGET = 120_000;
const ANTHROPIC_PROMPT_BUDGET = 200_000;
const MILLION_CONTEXT_MINIMUM = 750_000;

function positiveInteger(value: unknown): number | undefined {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? Math.floor(numeric) : undefined;
}

function registeredModelCapacity(provider: string, model: string): number | undefined {
  if (/^deepseek-v4-(?:pro|flash)(?:$|[-:])/.test(model)) return 1_000_000;

  // Mini/nano/image variants have different limits and deliberately fall through.
  if (
    provider === 'openai'
    && /^gpt-5\.(?:4|5|6)(?:$|-(?:pro|sol|terra|luna)(?:$|-))/.test(model)
  ) {
    return 1_050_000;
  }

  if (/^gemini-3(?:\.|-|$)/.test(model) && !model.includes('image')) return 1_000_000;
  return undefined;
}

export function classifyContextWindow(maxPromptTokens: number): ModelContextClass {
  return maxPromptTokens >= MILLION_CONTEXT_MINIMUM ? 'million' : 'standard';
}

export function resolveModelContextCapacity(
  runnerMaxContextTokens?: number,
  env: NodeJS.ProcessEnv = process.env,
): ModelContextCapacity {
  const provider = String(env.XIAOBA_LLM_PROVIDER || 'openai').trim().toLowerCase();
  const model = String(env.XIAOBA_LLM_MODEL || '').trim().toLowerCase();
  const environmentOverride = positiveInteger(env.XIAOBA_LLM_MAX_PROMPT_TOKENS);
  const runnerOverride = positiveInteger(runnerMaxContextTokens);
  const registered = registeredModelCapacity(provider, model);

  const maxPromptTokens = environmentOverride
    ?? runnerOverride
    ?? registered
    ?? (provider === 'anthropic' || model.includes('claude')
      ? ANTHROPIC_PROMPT_BUDGET
      : DEFAULT_PROMPT_BUDGET);
  const source = environmentOverride
    ? 'environment'
    : runnerOverride
      ? 'runner_option'
      : registered
        ? 'model_registry'
        : 'provider_fallback';

  return {
    provider,
    model,
    maxPromptTokens,
    contextClass: classifyContextWindow(maxPromptTokens),
    source,
  };
}

