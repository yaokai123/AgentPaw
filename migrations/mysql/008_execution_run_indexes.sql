ALTER TABLE xiaoba_cost_events
  ADD COLUMN run_id VARCHAR(190) NULL AFTER task_id,
  ADD KEY idx_xiaoba_cost_run_occurred (run_id, occurred_at);

ALTER TABLE xiaoba_tool_authorization_audit
  ADD COLUMN run_id VARCHAR(190) NULL AFTER task_id,
  ADD KEY idx_xiaoba_tool_audit_run_occurred (run_id, occurred_at);
