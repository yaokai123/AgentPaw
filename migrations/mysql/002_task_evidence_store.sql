CREATE TABLE IF NOT EXISTS xiaoba_task_evidence_objects (
  reference_path VARCHAR(512) NOT NULL PRIMARY KEY,
  object_kind VARCHAR(32) NOT NULL,
  session_id VARCHAR(160) NOT NULL,
  node_id VARCHAR(200) NULL,
  occurred_at DATETIME(3) NOT NULL,
  payload_json JSON NULL,
  text_payload LONGTEXT NOT NULL,
  KEY idx_xiaoba_task_evidence_session (session_id, object_kind),
  KEY idx_xiaoba_task_evidence_node (node_id),
  KEY idx_xiaoba_task_evidence_occurred_at (occurred_at)
);
