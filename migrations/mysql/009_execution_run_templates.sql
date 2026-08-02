CREATE TABLE IF NOT EXISTS xiaoba_execution_runs (
  run_id VARCHAR(190) NOT NULL PRIMARY KEY,
  status VARCHAR(32) NOT NULL,
  source VARCHAR(64) NOT NULL,
  workflow_id VARCHAR(190) NULL,
  issue_id VARCHAR(190) NULL,
  stage_id VARCHAR(190) NULL,
  tenant_id VARCHAR(96) NULL,
  workspace_id VARCHAR(160) NULL,
  user_id VARCHAR(160) NULL,
  updated_at DATETIME(3) NOT NULL,
  payload_json JSON NOT NULL,
  KEY idx_execution_runs_status_updated (status, updated_at),
  KEY idx_execution_runs_workflow_updated (workflow_id, updated_at),
  KEY idx_execution_runs_issue_updated (issue_id, updated_at)
);

CREATE TABLE IF NOT EXISTS xiaoba_restricted_dag_templates (
  template_id VARCHAR(190) NOT NULL PRIMARY KEY,
  title VARCHAR(240) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  tenant_id VARCHAR(96) NULL,
  workspace_id VARCHAR(160) NULL,
  payload_json JSON NOT NULL,
  KEY idx_dag_templates_updated (updated_at)
);
