ALTER TABLE xiaoba_structured_evidence
  ADD COLUMN tenant_id VARCHAR(96) NULL AFTER occurred_at,
  ADD COLUMN workspace_id VARCHAR(160) NULL AFTER tenant_id,
  ADD COLUMN user_id VARCHAR(160) NULL AFTER workspace_id,
  ADD COLUMN agent_id VARCHAR(160) NULL AFTER user_id,
  ADD COLUMN task_id VARCHAR(160) NULL AFTER agent_id,
  ADD COLUMN role_name VARCHAR(120) NULL AFTER task_id,
  ADD COLUMN metadata_json JSON NULL AFTER role_name,
  ADD KEY idx_xiaoba_evidence_tenant_occurred (tenant_id, occurred_at),
  ADD KEY idx_xiaoba_evidence_user_occurred (tenant_id, user_id, occurred_at),
  ADD KEY idx_xiaoba_evidence_task (tenant_id, task_id);

ALTER TABLE xiaoba_task_evidence_objects
  ADD COLUMN tenant_id VARCHAR(96) NULL AFTER occurred_at,
  ADD COLUMN workspace_id VARCHAR(160) NULL AFTER tenant_id,
  ADD COLUMN user_id VARCHAR(160) NULL AFTER workspace_id,
  ADD COLUMN agent_id VARCHAR(160) NULL AFTER user_id,
  ADD COLUMN task_id VARCHAR(160) NULL AFTER agent_id,
  ADD COLUMN role_name VARCHAR(120) NULL AFTER task_id,
  ADD COLUMN metadata_json JSON NULL AFTER role_name,
  ADD KEY idx_xiaoba_task_evidence_tenant_occurred (tenant_id, occurred_at),
  ADD KEY idx_xiaoba_task_evidence_user_occurred (tenant_id, user_id, occurred_at),
  ADD KEY idx_xiaoba_task_evidence_task (tenant_id, task_id);
