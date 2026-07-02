import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import { spawnSync } from 'node:child_process';

describe('Ops health service readiness', () => {
  test('checks Dashboard and Pet service endpoints when --services is enabled', () => {
    const result = spawnSync(
      process.execPath,
      ['scripts/health-check.mjs', '--services'],
      {
        cwd: process.cwd(),
        encoding: 'utf-8',
        timeout: 120_000,
        env: {
          ...process.env,
          LOG_INGEST_AUTO_ENABLED: 'false',
          XIAOBA_PET_DESKTOP: 'false',
        },
      },
    );

    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /PASS service_dashboard_root_status/);
    assert.match(result.stdout, /PASS service_dashboard_api_status/);
    assert.match(result.stdout, /PASS service_pet_root_status/);
    assert.match(result.stdout, /PASS service_pet_api_status/);
    assert.match(result.stdout, /PASS service_dashboard_non_loopback_requires_token/);
    assert.match(result.stdout, /ops health passed: \d+ checks \(services enabled\)/);
  });
});
