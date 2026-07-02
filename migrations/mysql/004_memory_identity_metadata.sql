ALTER TABLE xiaoba_long_term_memory
  ADD COLUMN tenant_id VARCHAR(96) NULL AFTER updated_at,
  ADD COLUMN workspace_id VARCHAR(160) NULL AFTER tenant_id,
  ADD COLUMN user_id VARCHAR(160) NULL AFTER workspace_id,
  ADD COLUMN agent_id VARCHAR(160) NULL AFTER user_id,
  ADD COLUMN task_id VARCHAR(160) NULL AFTER agent_id,
  ADD COLUMN role_name VARCHAR(120) NULL AFTER task_id,
  ADD COLUMN metadata_json JSON NULL AFTER role_name,
  ADD KEY idx_xiaoba_memory_tenant_updated (tenant_id, updated_at),
  ADD KEY idx_xiaoba_memory_user_updated (tenant_id, user_id, updated_at),
  ADD KEY idx_xiaoba_memory_task (tenant_id, task_id);
