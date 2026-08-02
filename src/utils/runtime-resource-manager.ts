import { CostEventStore } from './cost-event-store';
import { MysqlStatePersistence } from './mysql-state-persistence';
import { SessionStore } from './session-store';
import { TaskStore } from './task-store';
import { ToolAuditStore } from './tool-audit-store';

/**
 * Close shared persistence clients used by one-shot runners and isolated tests.
 * Long-lived application surfaces should call this only during shutdown.
 */
export async function closeRuntimeResources(options: { resetSingletons?: boolean } = {}): Promise<void> {
  const sessionStore = SessionStore.getInstance();
  const taskStore = TaskStore.getInstance();
  const results = await Promise.allSettled([
    sessionStore.close(),
    taskStore.close(),
    MysqlStatePersistence.close(),
    CostEventStore.close(),
    ToolAuditStore.close(),
  ]);
  if (options.resetSingletons) {
    SessionStore.setInstanceForTest(null);
    TaskStore.setInstanceForTest(null);
  }
  const failures = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
  if (failures.length > 0) {
    throw new Error(`Failed to close one or more runtime resources: ${failures.map(result => String(result.reason)).join('; ')}`);
  }
}
