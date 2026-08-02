CREATE TABLE IF NOT EXISTS xiaoba_execution_run_events (
  event_id VARCHAR(190) NOT NULL PRIMARY KEY,
  run_id VARCHAR(190) NOT NULL,
  event_type VARCHAR(64) NOT NULL,
  node_id VARCHAR(190) NULL,
  occurred_at DATETIME(3) NOT NULL,
  payload_json JSON NOT NULL,
  KEY idx_execution_run_events_run_time (run_id, occurred_at)
);

CREATE TABLE IF NOT EXISTS xiaoba_execution_write_attempts (
  idempotency_key VARCHAR(255) NOT NULL PRIMARY KEY,
  run_id VARCHAR(190) NOT NULL,
  node_id VARCHAR(190) NOT NULL,
  args_digest CHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL,
  verifier_id VARCHAR(190) NOT NULL,
  verifier_status VARCHAR(32) NULL,
  artifact_path VARCHAR(1024) NULL,
  updated_at DATETIME(3) NOT NULL,
  payload_json JSON NOT NULL,
  KEY idx_execution_write_attempts_run_node (run_id, node_id)
);
