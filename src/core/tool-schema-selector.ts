import { Message } from '../types';
import { ToolDefinition, ToolSurface } from '../types/tool';

const CODING_TOOLS = [
  'read_file',
  'grep',
  'glob',
  'edit_file',
  'write_file',
  'execute_shell',
] as const;

const TOOL_GROUPS: Array<{ pattern: RegExp; names: string[] }> = [
  {
    pattern: /\b(code|repo|repository|file|source|implementation|bug|fix|refactor|optimi[sz]e|build|test|lint|compile|install|npm|python|typescript|javascript)\b|代码|项目|仓库|文件|源码|实现|修复|优化|构建|测试|编译|安装/i,
    names: [...CODING_TOOLS],
  },
  {
    pattern: /\b(read|inspect|search|find|locate|grep|look up)\b|读取|查看|检查|搜索|查找|定位/i,
    names: ['read_file', 'grep', 'glob'],
  },
  {
    pattern: /\b(edit|write|change|modify|patch|create|delete|rename)\b|编辑|写入|修改|改动|创建|删除|重命名/i,
    names: ['read_file', 'grep', 'glob', 'edit_file', 'write_file'],
  },
  {
    pattern: /\b(run|execute|command|shell|terminal|powershell|validate|verify)\b|运行|执行|命令|终端|验证/i,
    names: ['execute_shell', 'read_file'],
  },
  {
    pattern: /\b(log|trace|incident|error|failure|diagnos|inspect)\b|日志|链路|故障|错误|失败|诊断|审计/i,
    names: ['inspect_evidence', 'ingest_log', 'analyze_log', 'inspect_pending_logs', 'run_inspector_batch', 'run_pending_log_batch'],
  },
  {
    pattern: /\b(agent|subagent|worker|background|delegate|colleague|coworker)\b|智能体|子任务|后台|派发|同事/i,
    names: ['spawn_subagent', 'check_subagent', 'stop_subagent', 'resume_subagent', 'ask_parent'],
  },
  {
    pattern: /\b(codex|engineer|coding task|job|dispatch)\b|工程师|编码任务|调度/i,
    names: [
      'engineer_task_run',
      'codex_job_start',
    ],
  },
  {
    pattern: /\b(status|progress|list)\b|状态|进度|列表/i,
    names: [
      'engineer_task_status',
      'codex_job_status',
      'codex_session_list',
      'check_subagent',
    ],
  },
  {
    pattern: /\b(cancel|stop|terminate)\b|取消|停止|终止/i,
    names: [
      'engineer_task_cancel',
      'codex_job_cancel',
      'stop_subagent',
    ],
  },
  {
    pattern: /\b(queue|requeue|dead.?letter|retry)\b|队列|重新入队|死信|重试/i,
    names: [
      'engineer_task_queue_status',
      'engineer_task_requeue',
    ],
  },
  {
    pattern: /\b(review|evaluate|evaluation|benchmark|scorecard|e2e|quality)\b|审查|评审|评测|基准|评分|质量/i,
    names: ['reviewer_eval_prepare', 'reviewer_module_test', 'reviewer_xiaoba_cli_e2e'],
  },
];

const FILE_DELIVERY_PATTERN = /\b(send|attach|upload|download|deliver).{0,20}\b(file|artifact|report)\b|发送.{0,12}(文件|报告|产物)|(文件|报告|产物).{0,12}发送|附件|上传|下载/i;
const MAX_SELECTED_TOOLS = 10;
const MANAGED_TOOL_NAMES = new Set([
  ...CODING_TOOLS,
  'send_text',
  'send_file',
  'ingest_log',
  'inspect_evidence',
  'spawn_subagent',
  'check_subagent',
  'stop_subagent',
  'resume_subagent',
  'ask_parent',
  'skill',
]);
const MANAGED_TOOL_PREFIX = /^(engineer_|codex_|reviewer_|inspect_|analyze_|run_inspector|run_pending)/;

export interface ToolSchemaSelectionOptions {
  activeSkillName?: string;
  surface?: ToolSurface;
  enabled?: boolean;
}

export interface ToolSchemaSelection {
  tools: ToolDefinition[];
  mode: 'full' | 'selected';
  reason: string;
}

function contentToText(message: Message): string {
  if (typeof message.content === 'string') {
    return message.content;
  }
  if (!Array.isArray(message.content)) {
    return '';
  }
  return message.content
    .filter(block => block.type === 'text')
    .map(block => block.type === 'text' ? block.text : '')
    .join('\n');
}

function collectRecentTaskText(messages: Message[]): string {
  return messages
    .filter(message => message.role === 'user')
    .slice(-3)
    .map(contentToText)
    .join('\n')
    .trim();
}

function collectPreviouslyUsedTools(messages: Message[]): Set<string> {
  const names = new Set<string>();
  for (const message of messages) {
    if (message.role === 'assistant') {
      for (const toolCall of message.tool_calls || []) {
        names.add(toolCall.function.name);
      }
    }
    if (message.role === 'tool' && message.name) {
      names.add(message.name);
    }
  }
  return names;
}

function addMatchingSpecializedTools(
  selected: Set<string>,
  tools: ToolDefinition[],
  taskText: string,
): void {
  const taskTokens = new Set(
    taskText
      .toLowerCase()
      .split(/[^a-z0-9_-]+/)
      .map(token => token.trim())
      .filter(token => token.length >= 4),
  );

  for (const tool of tools) {
    const nameTokens = tool.name
      .toLowerCase()
      .split(/[_-]+/)
      .filter(token => token.length >= 4);
    const matchedTokens = nameTokens.filter(token => taskTokens.has(token));
    const normalizedName = tool.name.toLowerCase().replace(/[_-]+/g, ' ');
    if (
      matchedTokens.length >= Math.min(2, nameTokens.length)
      || taskText.toLowerCase().includes(normalizedName)
    ) {
      selected.add(tool.name);
    }
  }
}

function prioritizeActiveSkillTools(tools: ToolDefinition[]): ToolDefinition[] {
  const coding = new Set<string>(CODING_TOOLS);
  const score = (name: string): number => {
    if (!MANAGED_TOOL_NAMES.has(name) && !MANAGED_TOOL_PREFIX.test(name)) return 0;
    if (name === 'skill' || name === 'send_text') return 0;
    if (/^(engineer_|codex_|reviewer_|inspect_|analyze_|run_inspector|run_pending)/.test(name)) return 1;
    if (coding.has(name)) return 2;
    if (name === 'send_file') return 3;
    return 4;
  };
  return tools
    .map((tool, index) => ({ tool, index, score: score(tool.name) }))
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map(item => item.tool);
}

function isManagedTool(tool: ToolDefinition): boolean {
  return MANAGED_TOOL_NAMES.has(tool.name) || MANAGED_TOOL_PREFIX.test(tool.name);
}

export function selectToolSchemas(
  allTools: ToolDefinition[],
  messages: Message[],
  options: ToolSchemaSelectionOptions = {},
): ToolSchemaSelection {
  if (options.enabled === false || allTools.length <= MAX_SELECTED_TOOLS) {
    return { tools: allTools, mode: 'full', reason: 'disabled_or_small_catalog' };
  }

  const taskText = collectRecentTaskText(messages);
  if (!taskText) {
    return { tools: allTools, mode: 'full', reason: 'missing_task_text' };
  }

  const available = new Set(allTools.map(tool => tool.name));
  const selected = collectPreviouslyUsedTools(messages);

  for (const tool of allTools) {
    if (!isManagedTool(tool)) {
      selected.add(tool.name);
    }
  }
  if (options.activeSkillName) {
    for (const name of CODING_TOOLS) {
      selected.add(name);
    }
  }
  if (available.has('skill')) {
    selected.add('skill');
  }
  if (
    options.surface === 'feishu'
    || options.surface === 'weixin'
    || options.surface === 'pet'
  ) {
    selected.add('send_text');
  }
  if (FILE_DELIVERY_PATTERN.test(taskText)) {
    selected.add('send_file');
  }

  for (const group of TOOL_GROUPS) {
    if (group.pattern.test(taskText)) {
      for (const name of group.names) {
        selected.add(name);
      }
    }
  }
  addMatchingSpecializedTools(selected, allTools, taskText);

  const filtered = allTools.filter(tool => selected.has(tool.name));
  if (filtered.length === 0) {
    return { tools: [], mode: 'selected', reason: 'conversational_no_tools' };
  }

  if (filtered.length > MAX_SELECTED_TOOLS && !options.activeSkillName) {
    return { tools: allTools, mode: 'full', reason: 'ambiguous_large_selection' };
  }

  const selectedTools = options.activeSkillName
    ? prioritizeActiveSkillTools(filtered).slice(0, MAX_SELECTED_TOOLS)
    : filtered;
  return {
    tools: selectedTools,
    mode: selectedTools.length === allTools.length ? 'full' : 'selected',
    reason: options.activeSkillName ? 'active_skill_task_match' : 'task_match',
  };
}
