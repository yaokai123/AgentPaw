CREATE INDEX idx_xiaoba_tool_audit_resource_occurred
  ON xiaoba_tool_authorization_audit (resource_type, resource_action, resource_sensitivity, occurred_at);
