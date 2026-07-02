import { spawnSync } from 'node:child_process';

export function cleanSwebenchWorkspaceArtifacts(workspace) {
  const status = spawnSync('git', ['status', '--porcelain', '--untracked-files=all'], {
    cwd: workspace,
    encoding: 'utf-8',
    windowsHide: true,
  });
  if (status.error || status.status !== 0) {
    return {
      status: 'failed',
      removed: [],
      error: status.error?.message || String(status.stderr || '').trim() || `git_status_${status.status}`,
    };
  }
  const removed = String(status.stdout || '')
    .split(/\r?\n/)
    .filter(line => line.startsWith('?? '))
    .map(line => line.slice(3));
  const cleanup = spawnSync('git', ['clean', '-fdx'], {
    cwd: workspace,
    encoding: 'utf-8',
    windowsHide: true,
  });
  return {
    status: cleanup.error || cleanup.status !== 0 ? 'failed' : 'pass',
    removed,
    error: cleanup.error?.message
      || (cleanup.status !== 0 ? String(cleanup.stderr || '').trim() || `git_clean_${cleanup.status}` : null),
  };
}
