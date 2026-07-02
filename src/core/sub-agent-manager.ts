import { AIService } from '../utils/ai-service';
import { SkillManager } from '../skills/skill-manager';
import { Logger } from '../utils/logger';
import { SubAgentSession, SubAgentInfo, SubAgentSpawnOptions } from './sub-agent-session';
import { randomUUID } from 'crypto';
import { TaskStore } from '../utils/task-store';

// ─── 平台回调注册 ───────────────────────────────────────

export interface PlatformCallbacks {
  /** 向主会话投递消息，触发主 agent 新一轮推理 */
  injectMessage: (text: string) => Promise<void>;
}

export type StopSubAgentResult = 'stopped' | 'not_found' | 'forbidden' | 'not_running';

// ─── SubAgentManager ────────────────────────────────────

/**
 * SubAgentManager - 子智能体管理器（单例）
 *
 * 管理所有后台运行的 SubAgentSession 的生命周期。
 * 按 parentSessionKey 隔离，每个主会话最多同时运行 MAX_CONCURRENT 个子任务。
 */
export class SubAgentManager {
  private static instance: SubAgentManager;

  /** 所有子智能体，key = subagent id */
  private subAgents = new Map<string, SubAgentSession>();
  /** 子智能体 → 父会话 key 的映射 */
  private parentMap = new Map<string, string>();
  /** 持久化的平台回调，key = 父会话 sessionKey */
  private platformCallbacks = new Map<string, PlatformCallbacks>();

  private static readonly MAX_CONCURRENT_PER_SESSION = 3;
  /** 完成后保留信息的时间（ms） */
  private static readonly RETENTION_MS = 30 * 60 * 1000;

  private constructor() { }

  static getInstance(): SubAgentManager {
    if (!SubAgentManager.instance) {
      SubAgentManager.instance = new SubAgentManager();
    }
    return SubAgentManager.instance;
  }

  // ─── 平台回调注册（由 FeishuBot 等消息入口调用，持久化） ─

  /**
   * 注册平台回调。消息入口在创建/获取 session 时调用一次，
   * 不随 handleMessage 结束而注销，保证子智能体完成后能通知主 Agent。
   */
  registerPlatformCallbacks(sessionKey: string, callbacks: PlatformCallbacks): void {
    this.platformCallbacks.set(sessionKey, callbacks);
  }

  // ─── 子智能体生命周期 ─────────────────────────────────

  /**
   * 派遣子智能体执行任务
   */
  async spawn(
    parentSessionKey: string,
    skillName: string,
    taskDescription: string,
    userMessage: string,
    workingDirectory: string,
    aiService: AIService,
    skillManager: SkillManager,
    spawnOptions: Pick<SubAgentSpawnOptions, 'roleName'> = {},
  ): Promise<SubAgentInfo | { error: string }> {
    // 并发限制
    const running = (await this.listByParent(parentSessionKey)).filter(s => s.status === 'running');
    if (running.length >= SubAgentManager.MAX_CONCURRENT_PER_SESSION) {
      return { error: `最多同时运行 ${SubAgentManager.MAX_CONCURRENT_PER_SESSION} 个子任务，当前已有 ${running.length} 个在运行` };
    }

    // 检查 skill 是否存在
    const skill = skillManager.getSkill(skillName);
    if (!skill) {
      return { error: `Skill "${skillName}" 不存在` };
    }

    const id = `sub-${randomUUID()}`;

    // 获取平台回调（子智能体需要 injectMessage 向主 Agent 报告）
    const platform = this.platformCallbacks.get(parentSessionKey);
    if (!platform) {
      return { error: '平台回调未注册，无法派遣子智能体' };
    }

    const options: SubAgentSpawnOptions = {
      skillName,
      taskDescription,
      userMessage,
      workingDirectory,
      roleName: spawnOptions.roleName,
      notifyParent: async (subAgentId, taskDesc, question) => {
        const msg = `[子智能体 ${subAgentId} 反馈]\n任务：${taskDesc}\n需要你的指示：${question}`;
        await platform.injectMessage(msg);
      },
    };

    const session = new SubAgentSession(id, aiService, skillManager, options);
    this.subAgents.set(id, session);
    this.parentMap.set(id, parentSessionKey);
    await TaskStore.getInstance().saveTask('sub_agent', id, { parentSessionKey, info: session.getInfo() });

    // fire-and-forget
    session.run().finally(() => {
      // 通知主 agent 子智能体已完成（stopped 不通知）
      if (session.status !== 'stopped') {
        const info = session.getInfo();
        const statusLabel = info.status === 'completed' ? '已完成' : '失败';
        const fileList = info.outputFiles.length > 0
          ? `\n产出文件：\n${info.outputFiles.map(f => `- ${f}`).join('\n')}`
          : '';
        const msg = `[子智能体 ${id} ${statusLabel}]\n任务：${taskDescription}\n结果：${info.resultSummary || '（无结果）'}${fileList}`;
        platform.injectMessage(msg).catch(err => {
          Logger.warning(`[SubAgentManager] 通知主 agent 失败: ${err.message}`);
        });
      }

      // 完成后保留一段时间供查询，然后清理
      void TaskStore.getInstance().saveTask('sub_agent', id, { parentSessionKey, info: session.getInfo() });
      const retentionTimer = setTimeout(() => {
        this.subAgents.delete(id);
        this.parentMap.delete(id);
        void TaskStore.getInstance().deleteTask('sub_agent', id);
      }, SubAgentManager.RETENTION_MS);
      retentionTimer.unref?.();
    });

    Logger.info(`[SubAgentManager] 派遣 ${id} 执行 "${skillName}" (父会话: ${parentSessionKey})`);
    return session.getInfo();
  }

  /**
   * 停止子智能体
   */
  async stop(subAgentId: string): Promise<boolean> {
    const session = this.subAgents.get(subAgentId);
    if (!session || session.status !== 'running') {
      return false;
    }
    session.stop();
    await TaskStore.getInstance().saveTask('sub_agent', subAgentId, { parentSessionKey: this.parentMap.get(subAgentId) || '', info: session.getInfo() });
    Logger.info(`[SubAgentManager] 已停止 ${subAgentId}`);
    return true;
  }

  /**
   * 按父会话停止子智能体（防止跨会话越权）
   */
  async stopForParent(parentSessionKey: string, subAgentId: string): Promise<StopSubAgentResult> {
    const owner = this.parentMap.get(subAgentId);
    if (!owner) {
      return 'not_found';
    }
    if (owner !== parentSessionKey) {
      return 'forbidden';
    }

    const session = this.subAgents.get(subAgentId);
    if (!session) {
      return 'not_found';
    }
    if (session.status !== 'running') {
      return 'not_running';
    }

    session.stop();
    await TaskStore.getInstance().saveTask('sub_agent', subAgentId, { parentSessionKey: owner, info: session.getInfo() });
    Logger.info(`[SubAgentManager] 已停止 ${subAgentId} (父会话: ${parentSessionKey})`);
    return 'stopped';
  }

  /**
   * 恢复挂起的子智能体（主 agent 提供答案）
   */
  async resumeForParent(parentSessionKey: string, subAgentId: string, answer: string): Promise<'resumed' | 'not_found' | 'forbidden' | 'not_waiting'> {
    const owner = this.parentMap.get(subAgentId);
    if (!owner) return 'not_found';
    if (owner !== parentSessionKey) return 'forbidden';

    const session = this.subAgents.get(subAgentId);
    if (!session) return 'not_found';
    if (!session.resume(answer)) return 'not_waiting';

    await TaskStore.getInstance().saveTask('sub_agent', subAgentId, { parentSessionKey: owner, info: session.getInfo() });
    Logger.info(`[SubAgentManager] 已恢复 ${subAgentId} (父会话: ${parentSessionKey})`);
    return 'resumed';
  }

  /**
   * 子智能体请求父会话输入。
   */
  async requestParentInput(subAgentId: string, question: string): Promise<string> {
    const session = this.subAgents.get(subAgentId);
    if (!session) {
      throw new Error(`未找到子智能体 ${subAgentId}`);
    }
    const resultPromise = session.waitForParentInput(question);
    await TaskStore.getInstance().saveTask('sub_agent', subAgentId, { parentSessionKey: this.parentMap.get(subAgentId) || '', info: session.getInfo() });
    return resultPromise;
  }

  /**
   * 查询单个子智能体状态
   */
  async getInfo(subAgentId: string): Promise<SubAgentInfo | undefined> {
    const live = this.subAgents.get(subAgentId)?.getInfo();
    if (live) return live;
    const stored = await TaskStore.getInstance().loadTask<{ parentSessionKey: string; info: SubAgentInfo }>('sub_agent', subAgentId);
    return stored?.info;
  }

  /**
   * 按父会话查询子智能体（防止跨会话越权）
   */
  async getInfoForParent(parentSessionKey: string, subAgentId: string): Promise<SubAgentInfo | undefined> {
    const owner = this.parentMap.get(subAgentId);
    if (owner && owner === parentSessionKey) {
      return this.subAgents.get(subAgentId)?.getInfo();
    }
    const stored = await TaskStore.getInstance().loadTask<{ parentSessionKey: string; info: SubAgentInfo }>('sub_agent', subAgentId);
    if (stored && stored.parentSessionKey === parentSessionKey) {
      return stored.info;
    }
    return undefined;
  }

  /**
   * 列出某个父会话下的所有子智能体
   */
  async listByParent(parentSessionKey: string): Promise<SubAgentInfo[]> {
    const result: SubAgentInfo[] = [];
    const seen = new Set<string>();
    
    for (const [id, session] of this.subAgents) {
      if (this.parentMap.get(id) === parentSessionKey) {
        result.push(session.getInfo());
        seen.add(id);
      }
    }
    
    const stored = await TaskStore.getInstance().listTasks<{ parentSessionKey: string; info: SubAgentInfo }>('sub_agent');
    for (const task of stored) {
      if (task.parentSessionKey === parentSessionKey && !seen.has(task.info.id)) {
        result.push(task.info);
        seen.add(task.info.id);
      }
    }
    
    return result;
  }
}
