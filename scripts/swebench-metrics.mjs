export function parseSwebenchMetrics(text) {
  const totals = emptyMetrics();
  const phases = {};

  for (const line of String(text || '').split(/\r?\n/)) {
    const usage = line.match(
      /\[Metrics\].*?AI调用:\s*(\d+)次,\s*tokens:\s*(\d+)\+(\d+)=\d+/,
    );
    if (usage) {
      const target = phaseTarget(phases, line);
      addUsage(totals, usage);
      addUsage(target, usage);
      continue;
    }

    const breakdown = line.match(
      /\[MetricsTokenEstimate\]\s*system=(\d+),\s*user=(\d+),\s*assistant=(\d+),\s*tool_results=(\d+),\s*tool_definitions=(\d+),\s*total=(\d+)/,
    );
    if (breakdown) {
      const target = phaseTarget(phases, line);
      addBreakdown(totals.estimatedPromptBreakdown, breakdown);
      addBreakdown(target.estimatedPromptBreakdown, breakdown);
    }
  }

  return {
    aiCalls: totals.aiCalls,
    inputTokens: totals.inputTokens,
    outputTokens: totals.outputTokens,
    estimatedPromptBreakdown: totals.estimatedPromptBreakdown,
    phases,
  };
}

function phaseTarget(phases, line) {
  const phase = line.match(/\bphase=([a-z][a-z0-9-]*)\b/i)?.[1] || 'unattributed';
  phases[phase] ||= emptyMetrics();
  return phases[phase];
}

function emptyMetrics() {
  return {
    aiCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    estimatedPromptBreakdown: {
      system: 0,
      user: 0,
      assistant: 0,
      tool_results: 0,
      tool_definitions: 0,
      total: 0,
    },
  };
}

function addUsage(target, match) {
  target.aiCalls += Number(match[1] || 0);
  target.inputTokens += Number(match[2] || 0);
  target.outputTokens += Number(match[3] || 0);
}

function addBreakdown(target, match) {
  target.system += Number(match[1] || 0);
  target.user += Number(match[2] || 0);
  target.assistant += Number(match[3] || 0);
  target.tool_results += Number(match[4] || 0);
  target.tool_definitions += Number(match[5] || 0);
  target.total += Number(match[6] || 0);
}
