export interface StructuredCompressionReleaseDecision {
  requested: boolean;
  enabled: boolean;
  profile: 'deepseek-v4-nonthinking' | 'unvalidated';
  reason: string;
}

export function resolveStructuredCompressionRelease(
  env: NodeJS.ProcessEnv = process.env,
): StructuredCompressionReleaseDecision {
  const requested = env.XIAOBA_CONTEXT_STRUCTURED_COMPRESSION_ENABLED === 'true';
  if (!requested) {
    return { requested, enabled: false, profile: 'unvalidated', reason: 'not_requested' };
  }

  const provider = String(env.XIAOBA_LLM_PROVIDER || 'openai').trim().toLowerCase();
  const model = String(env.XIAOBA_LLM_MODEL || '').trim().toLowerCase();
  const apiBase = String(env.XIAOBA_LLM_API_BASE || '').trim().toLowerCase();
  const thinkingMode = String(env.XIAOBA_LLM_THINKING_MODE || '').trim().toLowerCase();
  const hasBackup = Object.entries(env).some(([key, value]) =>
    key.startsWith('XIAOBA_LLM_BACKUP') && Boolean(String(value || '').trim()),
  );
  const isDeepSeek = provider === 'openai'
    && model.startsWith('deepseek-v4-')
    && apiBase.includes('api.deepseek.com');

  if (!isDeepSeek) {
    return { requested, enabled: false, profile: 'unvalidated', reason: 'provider_model_not_validated' };
  }
  if (thinkingMode !== 'disabled') {
    return { requested, enabled: false, profile: 'unvalidated', reason: 'thinking_mode_not_validated' };
  }
  if (hasBackup) {
    return { requested, enabled: false, profile: 'unvalidated', reason: 'backup_provider_mode_not_validated' };
  }

  return {
    requested,
    enabled: true,
    profile: 'deepseek-v4-nonthinking',
    reason: 'three_consecutive_live_gates_passed',
  };
}
