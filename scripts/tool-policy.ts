import * as fs from 'fs';
import {
  deleteTenantToolPolicy,
  deleteTenantToolRole,
  deleteTenantToolUser,
  loadToolPolicyDocument,
  saveToolPolicyDocument,
  upsertTenantToolRole,
  upsertTenantToolUser,
  upsertTenantToolPolicy,
  validateTenantPolicy,
  validateToolPolicyDocument,
} from '../src/tools/authorization/tool-policy-store';

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);

  try {
    if (!command || command === 'help' || command === '--help' || command === '-h') {
      printHelp();
      return;
    }

    if (command === 'list') {
      const loaded = loadToolPolicyDocument();
      writeJson({
        path: loaded.path,
        exists: loaded.exists,
        tenants: Object.keys(loaded.document.tenants || {}),
        global: loaded.document.global || {},
      });
      return;
    }

    if (command === 'get') {
      const tenantId = requireArg(args[0], 'tenant id');
      const loaded = loadToolPolicyDocument();
      const policy = loaded.document.tenants?.[tenantId];
      if (!policy) throw new Error(`Tenant policy not found: ${tenantId}`);
      writeJson({ path: loaded.path, tenantId, policy });
      return;
    }

    if (command === 'set-tenant') {
      const tenantId = requireArg(args[0], 'tenant id');
      const file = requireArg(args[1], 'policy JSON file');
      const policy = validateTenantPolicy(JSON.parse(fs.readFileSync(file, 'utf-8')));
      const saved = upsertTenantToolPolicy(tenantId, policy);
      writeJson({ ok: true, path: saved.path, tenantId, policy: saved.tenant });
      return;
    }

    if (command === 'delete-tenant') {
      const tenantId = requireArg(args[0], 'tenant id');
      writeJson({ ok: true, tenantId, ...deleteTenantToolPolicy(tenantId) });
      return;
    }

    if (command === 'set-role') {
      const tenantId = requireArg(args[0], 'tenant id');
      const roleId = requireArg(args[1], 'role id');
      const file = requireArg(args[2], 'role JSON file');
      const saved = upsertTenantToolRole(tenantId, roleId, JSON.parse(fs.readFileSync(file, 'utf-8')));
      writeJson({ ok: true, path: saved.path, tenantId, roleId, role: saved.role });
      return;
    }

    if (command === 'delete-role') {
      const tenantId = requireArg(args[0], 'tenant id');
      const roleId = requireArg(args[1], 'role id');
      writeJson({ ok: true, tenantId, roleId, ...deleteTenantToolRole(tenantId, roleId) });
      return;
    }

    if (command === 'set-user') {
      const tenantId = requireArg(args[0], 'tenant id');
      const userId = requireArg(args[1], 'user id');
      const file = requireArg(args[2], 'user JSON file');
      const saved = upsertTenantToolUser(tenantId, userId, JSON.parse(fs.readFileSync(file, 'utf-8')));
      writeJson({ ok: true, path: saved.path, tenantId, userId, user: saved.user });
      return;
    }

    if (command === 'delete-user') {
      const tenantId = requireArg(args[0], 'tenant id');
      const userId = requireArg(args[1], 'user id');
      writeJson({ ok: true, tenantId, userId, ...deleteTenantToolUser(tenantId, userId) });
      return;
    }

    if (command === 'validate') {
      const file = args[0];
      const input = file
        ? JSON.parse(fs.readFileSync(file, 'utf-8'))
        : loadToolPolicyDocument().document;
      const document = validateToolPolicyDocument(input);
      writeJson({ ok: true, document });
      return;
    }

    if (command === 'replace') {
      const file = requireArg(args[0], 'policy JSON file');
      const document = validateToolPolicyDocument(JSON.parse(fs.readFileSync(file, 'utf-8')));
      writeJson({ ok: true, ...saveToolPolicyDocument(document) });
      return;
    }

    throw new Error(`Unknown command: ${command}`);
  } catch (error: any) {
    console.error(`tool_policy: status=fail error=${error.message || String(error)}`);
    process.exitCode = 1;
  }
}

function requireArg(value: string | undefined, label: string): string {
  if (!value) throw new Error(`${label} is required.`);
  return value;
}

function writeJson(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}

function printHelp(): void {
  console.log([
    'tool_policy commands:',
    '  list',
    '  get <tenant-id>',
    '  set-tenant <tenant-id> <tenant-policy.json>',
    '  delete-tenant <tenant-id>',
    '  set-role <tenant-id> <role-id> <role-policy.json>',
    '  delete-role <tenant-id> <role-id>',
    '  set-user <tenant-id> <user-id> <user-policy.json>',
    '  delete-user <tenant-id> <user-id>',
    '  validate [tool-rbac.json]',
    '  replace <tool-rbac.json>',
    '',
    'Set XIAOBA_TOOL_POLICY_PATH to use a custom policy file path.',
  ].join('\n'));
}

void main();
