export type StateBackendMode = 'local' | 'redis' | 'mysql' | 'hybrid';
export type StateBackendKind = 'filesystem' | 'redis' | 'mysql';

export interface StateBackendConfig {
  mode: StateBackendMode;
  distributedRequired: boolean;
  durableSession: StateBackendKind;
  durableTask: StateBackendKind;
  longTermMemory: StateBackendKind;
  structuredEvidence: StateBackendKind;
  redisUrl?: string;
  mysqlDsn?: string;
  filesystemRoots: {
    sessions: string;
    memory: string;
    logs: string;
  };
  warnings: string[];
  errors: string[];
}

export function resolveStateBackendConfig(env: NodeJS.ProcessEnv = process.env): StateBackendConfig {
  const mode = normalizeMode(env.XIAOBA_STATE_BACKEND);
  const distributedRequired = isEnabled(env.XIAOBA_REQUIRE_DISTRIBUTED_STATE);
  const redisUrl = firstNonEmpty(env.XIAOBA_REDIS_URL, env.REDIS_URL);
  const mysqlDsn = firstNonEmpty(env.XIAOBA_MYSQL_DSN, buildMysqlDsn(env));
  const errors: string[] = [];
  const warnings: string[] = [];

  let durableSession: StateBackendKind = 'filesystem';
  let durableTask: StateBackendKind = env.XIAOBA_TASK_BACKEND === 'redis' ? 'redis' : 'filesystem';
  let longTermMemory: StateBackendKind = 'filesystem';
  let structuredEvidence: StateBackendKind = 'filesystem';

  if (mode === 'redis') {
    durableSession = 'redis';
    warnings.push('XIAOBA_STATE_BACKEND=redis only moves durable sessions; memory and structured evidence remain filesystem-backed unless hybrid/mysql is used.');
  } else if (mode === 'mysql') {
    durableSession = 'mysql';
    longTermMemory = 'mysql';
    structuredEvidence = 'mysql';
  } else if (mode === 'hybrid') {
    durableSession = 'redis';
    longTermMemory = 'mysql';
    structuredEvidence = 'mysql';
  }

  if (distributedRequired && mode === 'local') {
    errors.push('XIAOBA_REQUIRE_DISTRIBUTED_STATE=true requires XIAOBA_STATE_BACKEND=redis, mysql, or hybrid.');
  }

  if (distributedRequired && durableTask !== 'redis') {
    errors.push('XIAOBA_REQUIRE_DISTRIBUTED_STATE=true requires XIAOBA_TASK_BACKEND=redis.');
  }

  if ((durableSession === 'redis' || durableTask === 'redis') && !redisUrl) {
    errors.push('Redis-backed durable sessions/tasks require XIAOBA_REDIS_URL or REDIS_URL.');
  }

  if ((durableSession === 'mysql' || longTermMemory === 'mysql' || structuredEvidence === 'mysql') && !mysqlDsn) {
    errors.push('MySQL-backed state requires XIAOBA_MYSQL_DSN or MYSQL_HOST/MYSQL_USER/MYSQL_DATABASE.');
  }

  if (String(env.NODE_ENV || '').toLowerCase() === 'production') {
    if ((durableSession === 'redis' || durableTask === 'redis') && redisUrl && !hasStrongPassword(redisUrl, ['xiaoba_redis_local_only'])) {
      errors.push('Production Redis requires a non-default password in XIAOBA_REDIS_URL.');
    }
    if (
      (durableSession === 'mysql' || longTermMemory === 'mysql' || structuredEvidence === 'mysql')
      && mysqlDsn
      && !hasStrongPassword(mysqlDsn, ['xiaoba_pass', 'xiaoba_pass_local_only'])
    ) {
      errors.push('Production MySQL requires a non-default password in XIAOBA_MYSQL_DSN.');
    }
  }

  return {
    mode,
    distributedRequired,
    durableSession,
    durableTask,
    longTermMemory,
    structuredEvidence,
    redisUrl,
    mysqlDsn,
    filesystemRoots: {
      sessions: 'data/sessions',
      memory: 'memory/sessions',
      logs: 'logs/sessions',
    },
    warnings,
    errors,
  };
}

function normalizeMode(value: unknown): StateBackendMode {
  const raw = String(value || 'local').trim().toLowerCase();
  if (raw === 'redis' || raw === 'mysql' || raw === 'hybrid') {
    return raw;
  }
  return 'local';
}

function isEnabled(value: unknown): boolean {
  return ['1', 'true', 'yes', 'on'].includes(String(value || '').trim().toLowerCase());
}

function firstNonEmpty(...values: Array<string | undefined>): string | undefined {
  for (const value of values) {
    const trimmed = String(value || '').trim();
    if (trimmed) {
      return trimmed;
    }
  }
  return undefined;
}

function buildMysqlDsn(env: NodeJS.ProcessEnv): string | undefined {
  const host = String(env.MYSQL_HOST || '').trim();
  const user = String(env.MYSQL_USER || '').trim();
  const database = String(env.MYSQL_DATABASE || '').trim();
  if (!host || !user || !database) {
    return undefined;
  }

  const port = String(env.MYSQL_PORT || '3306').trim();
  const password = String(env.MYSQL_PASSWORD || '').trim();
  const auth = password
    ? `${encodeURIComponent(user)}:${encodeURIComponent(password)}`
    : encodeURIComponent(user);
  return `mysql://${auth}@${host}:${port}/${database}`;
}

function hasStrongPassword(urlText: string, rejected: string[]): boolean {
  try {
    const password = decodeURIComponent(new URL(urlText).password || '');
    return password.length >= 12 && !rejected.includes(password);
  } catch {
    return false;
  }
}
