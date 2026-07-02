import { Logger } from './logger';

export type ShutdownSignal = 'SIGINT' | 'SIGTERM';
export type ShutdownHandler = (signal: ShutdownSignal) => void | Promise<void>;

interface ShutdownOptions {
  timeoutMs?: number;
  exitProcess?: boolean;
}

interface ShutdownState {
  registered: boolean;
  shuttingDown: boolean;
  activeOperations: number;
  handlers: Map<string, ShutdownHandler>;
  waiters: Array<() => void>;
  timeoutMs: number;
  exitProcess: boolean;
}

const DEFAULT_SHUTDOWN_TIMEOUT_MS = 30000;

const state: ShutdownState = {
  registered: false,
  shuttingDown: false,
  activeOperations: 0,
  handlers: new Map(),
  waiters: [],
  timeoutMs: DEFAULT_SHUTDOWN_TIMEOUT_MS,
  exitProcess: true,
};

export class GracefulShutdown {
  static registerProcessHandlers(options: ShutdownOptions = {}): void {
    state.timeoutMs = options.timeoutMs ?? Number(process.env.XIAOBA_SHUTDOWN_TIMEOUT_MS || DEFAULT_SHUTDOWN_TIMEOUT_MS);
    state.exitProcess = options.exitProcess ?? true;

    if (state.registered) {
      return;
    }
    state.registered = true;

    process.once('SIGINT', () => {
      void this.shutdown('SIGINT');
    });
    process.once('SIGTERM', () => {
      void this.shutdown('SIGTERM');
    });
  }

  static addHandler(name: string, handler: ShutdownHandler): void {
    state.handlers.set(name, handler);
  }

  static removeHandler(name: string): void {
    state.handlers.delete(name);
  }

  static beginOperation(_label: string): () => void {
    state.activeOperations += 1;
    let ended = false;

    return () => {
      if (ended) {
        return;
      }
      ended = true;
      state.activeOperations = Math.max(0, state.activeOperations - 1);
      if (state.activeOperations === 0) {
        const waiters = state.waiters.splice(0);
        for (const resolve of waiters) {
          resolve();
        }
      }
    };
  }

  static isShuttingDown(): boolean {
    return state.shuttingDown;
  }

  static getActiveOperationCount(): number {
    return state.activeOperations;
  }

  static async shutdown(signal: ShutdownSignal): Promise<void> {
    if (state.shuttingDown) {
      return;
    }
    state.shuttingDown = true;

    Logger.warning(`[shutdown] received ${signal}; stopping services and waiting for active operations`);

    for (const [name, handler] of state.handlers) {
      try {
        await handler(signal);
      } catch (error: any) {
        Logger.error(`[shutdown] handler ${name} failed: ${String(error?.message || error)}`);
      }
    }

    const completed = await this.waitForIdle(state.timeoutMs);
    if (!completed) {
      Logger.warning(`[shutdown] timeout after ${state.timeoutMs}ms with ${state.activeOperations} active operation(s)`);
    }

    if (state.exitProcess) {
      process.exit(completed ? 0 : 1);
    }
  }

  private static waitForIdle(timeoutMs: number): Promise<boolean> {
    if (state.activeOperations === 0) {
      return Promise.resolve(true);
    }

    return new Promise(resolve => {
      const timeout = setTimeout(() => resolve(false), Math.max(1, timeoutMs));
      state.waiters.push(() => {
        clearTimeout(timeout);
        resolve(true);
      });
    });
  }
}
