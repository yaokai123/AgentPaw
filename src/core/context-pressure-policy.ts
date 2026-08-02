export type ContextPressureLevel = 'normal' | 'soft' | 'semantic' | 'hard';

export interface ContextPressureThresholds {
  soft: number;
  semantic: number;
  hard: number;
}

export interface ContextPressureInput {
  messageTokens: number;
  toolTokens: number;
  maxPromptTokens: number;
  reservedTokens?: number;
  thresholds?: Partial<ContextPressureThresholds>;
  semanticOptimizationRecommended?: boolean;
}

export interface ContextPressureDecision {
  level: ContextPressureLevel;
  messageTokens: number;
  toolTokens: number;
  reservedTokens: number;
  actualTokens: number;
  projectedTokens: number;
  projectedRatio: number;
  effectiveInputBudget: number;
  thresholds: ContextPressureThresholds;
  profile: 'standard' | 'million';
  thresholdTokens: ContextPressureThresholds;
  semanticForceTokens: number;
  trigger: 'none' | 'optimization_soft' | 'optimization_candidate' | 'optimization_semantic' | 'capacity_semantic' | 'capacity_hard';
}

const STANDARD_THRESHOLDS: ContextPressureThresholds = {
  soft: 0.6,
  semantic: 0.75,
  hard: 0.9,
};

const MILLION_THRESHOLDS: ContextPressureThresholds = {
  soft: 0.2,
  semantic: 0.4,
  hard: 0.92,
};

const DEFAULT_RESERVED_TOKENS = 8_000;
const MILLION_RESERVED_TOKENS = 32_000;
const MAX_RESERVED_RATIO = 0.15;
const MILLION_CONTEXT_MINIMUM = 750_000;
const MILLION_SEMANTIC_FORCE_RATIO = 0.8;

function validRatio(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 1;
}

function envRatio(name: string): number | undefined {
  const value = Number(process.env[name]);
  return validRatio(value) ? value : undefined;
}

export function resolveContextPressureThresholds(
  overrides: Partial<ContextPressureThresholds> = {},
  maxPromptTokens = 120_000,
): ContextPressureThresholds {
  const defaults = maxPromptTokens >= MILLION_CONTEXT_MINIMUM
    ? MILLION_THRESHOLDS
    : STANDARD_THRESHOLDS;
  const candidate: ContextPressureThresholds = {
    soft: overrides.soft
      ?? envRatio('XIAOBA_CONTEXT_SOFT_THRESHOLD')
      ?? defaults.soft,
    semantic: overrides.semantic
      ?? envRatio('XIAOBA_CONTEXT_SEMANTIC_THRESHOLD')
      ?? defaults.semantic,
    hard: overrides.hard
      ?? envRatio('XIAOBA_CONTEXT_HARD_THRESHOLD')
      ?? defaults.hard,
  };

  if (
    !validRatio(candidate.soft)
    || !validRatio(candidate.semantic)
    || !validRatio(candidate.hard)
    || candidate.soft >= candidate.semantic
    || candidate.semantic >= candidate.hard
  ) {
    return { ...defaults };
  }

  return candidate;
}

export function resolveContextReservedTokens(
  maxPromptTokens: number,
  override?: number,
): number {
  const envValue = Number(process.env.XIAOBA_CONTEXT_RESERVED_TOKENS);
  const requested = Number.isFinite(override) && Number(override) >= 0
    ? Number(override)
    : Number.isFinite(envValue) && envValue >= 0
      ? envValue
      : maxPromptTokens >= MILLION_CONTEXT_MINIMUM
        ? MILLION_RESERVED_TOKENS
        : DEFAULT_RESERVED_TOKENS;
  const cap = Math.max(0, Math.floor(maxPromptTokens * MAX_RESERVED_RATIO));
  return Math.min(Math.floor(requested), cap);
}

export function evaluateContextPressure(input: ContextPressureInput): ContextPressureDecision {
  const maxPromptTokens = Math.max(1, Math.floor(input.maxPromptTokens));
  const profile = maxPromptTokens >= MILLION_CONTEXT_MINIMUM ? 'million' : 'standard';
  const thresholds = resolveContextPressureThresholds(input.thresholds, maxPromptTokens);
  const reservedTokens = resolveContextReservedTokens(maxPromptTokens, input.reservedTokens);
  const messageTokens = Math.max(0, Math.floor(input.messageTokens));
  const toolTokens = Math.max(0, Math.floor(input.toolTokens));
  const actualTokens = messageTokens + toolTokens;
  const projectedTokens = actualTokens + reservedTokens;
  const projectedRatio = projectedTokens / maxPromptTokens;
  const thresholdTokens: ContextPressureThresholds = {
    soft: Math.floor(maxPromptTokens * thresholds.soft),
    semantic: Math.floor(maxPromptTokens * thresholds.semantic),
    hard: Math.floor(maxPromptTokens * thresholds.hard),
  };
  const requestedSemanticForceRatio = envRatio('XIAOBA_CONTEXT_MILLION_SEMANTIC_FORCE_THRESHOLD');
  const safeDefaultSemanticForceRatio = Math.min(
    MILLION_SEMANTIC_FORCE_RATIO,
    thresholds.hard - 0.05,
  );
  const semanticForceRatio = profile === 'million'
    ? requestedSemanticForceRatio
      && requestedSemanticForceRatio > thresholds.semantic
      && requestedSemanticForceRatio < thresholds.hard
      ? requestedSemanticForceRatio
      : safeDefaultSemanticForceRatio > thresholds.semantic
        ? safeDefaultSemanticForceRatio
        : (thresholds.semantic + thresholds.hard) / 2
    : thresholds.semantic;
  const semanticForceTokens = Math.floor(maxPromptTokens * semanticForceRatio);

  let level: ContextPressureLevel = 'normal';
  let trigger: ContextPressureDecision['trigger'] = 'none';
  if (projectedTokens >= thresholdTokens.hard) {
    level = 'hard';
    trigger = 'capacity_hard';
  } else if (profile === 'million' && actualTokens >= semanticForceTokens) {
    level = 'semantic';
    trigger = 'capacity_semantic';
  } else if (
    profile === 'million'
    && actualTokens >= thresholdTokens.semantic
    && !input.semanticOptimizationRecommended
  ) {
    level = 'soft';
    trigger = 'optimization_candidate';
  } else if (
    (profile === 'million' ? actualTokens : projectedTokens) >= thresholdTokens.semantic
  ) {
    level = 'semantic';
    trigger = 'optimization_semantic';
  } else if (
    (profile === 'million' ? actualTokens : projectedTokens) >= thresholdTokens.soft
  ) {
    level = 'soft';
    trigger = 'optimization_soft';
  }

  return {
    level,
    messageTokens,
    toolTokens,
    reservedTokens,
    actualTokens,
    projectedTokens,
    projectedRatio,
    effectiveInputBudget: Math.max(1, maxPromptTokens - reservedTokens),
    thresholds,
    profile,
    thresholdTokens,
    semanticForceTokens,
    trigger,
  };
}
