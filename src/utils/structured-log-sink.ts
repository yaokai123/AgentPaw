import { MysqlStatePersistence } from './mysql-state-persistence';
import type { SessionLogEntry } from './session-turn-logger';

export interface StructuredLogEnvelope {
  source: 'xiaoba-session-log';
  schema_version: number;
  emitted_at: string;
  entry: SessionLogEntry;
}

export class StructuredLogSink {
  static emit(entry: SessionLogEntry): void {
    if (stdoutEnabled()) {
      console.log(createStructuredLogLine(entry));
    }
    MysqlStatePersistence.persistEvidence(entry);
  }
}

export function createStructuredLogLine(entry: SessionLogEntry): string {
  const envelope: StructuredLogEnvelope = {
    source: 'xiaoba-session-log',
    schema_version: entry.schema_version,
    emitted_at: new Date().toISOString(),
    entry,
  };
  return JSON.stringify(envelope);
}

function stdoutEnabled(): boolean {
  return ['1', 'true', 'yes', 'on'].includes(String(process.env.XIAOBA_SESSION_LOG_STDOUT || '').trim().toLowerCase());
}
