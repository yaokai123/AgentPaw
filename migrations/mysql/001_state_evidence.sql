CREATE TABLE IF NOT EXISTS xiaoba_long_term_memory (
  session_key_hash VARCHAR(64) NOT NULL,
  memory_id VARCHAR(96) NOT NULL,
  kind VARCHAR(32) NOT NULL,
  text TEXT NOT NULL,
  confidence VARCHAR(16) NOT NULL,
  source_json JSON NOT NULL,
  first_seen_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (session_key_hash, memory_id),
  KEY idx_xiaoba_memory_updated_at (updated_at),
  KEY idx_xiaoba_memory_kind (kind)
);

CREATE TABLE IF NOT EXISTS xiaoba_structured_evidence (
  event_id VARCHAR(160) NOT NULL PRIMARY KEY,
  entry_type VARCHAR(32) NOT NULL,
  session_id VARCHAR(160) NOT NULL,
  session_type VARCHAR(64) NOT NULL,
  occurred_at DATETIME(3) NOT NULL,
  payload_json JSON NOT NULL,
  KEY idx_xiaoba_evidence_session (session_type, session_id),
  KEY idx_xiaoba_evidence_occurred_at (occurred_at)
);
