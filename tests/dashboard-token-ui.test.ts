import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';

describe('Dashboard token UI contract', () => {
  test('dashboard frontend persists token locally and attaches it to protected API calls', () => {
    const html = fs.readFileSync(path.join(process.cwd(), 'dashboard', 'index.html'), 'utf-8');
    const petRuntime = fs.readFileSync(path.join(process.cwd(), 'dashboard', 'pet-runtime.js'), 'utf-8');

    assert.match(html, /id="dashboard-token-input"/);
    assert.match(html, /xiaoba\.dashboard\.apiToken/);
    assert.match(html, /headers\['X-XiaoBa-Token'\]\s*=\s*token/);
    assert.match(html, /new EventSource\(authUrl\(API\+'\/api\/room\/events/);
    assert.match(html, /new XiaoBaPetRuntime\.PetClient\(\{ api: API, tokenProvider: getDashboardToken \}\)/);

    assert.match(petRuntime, /tokenProvider/);
    assert.match(petRuntime, /'X-XiaoBa-Token': token/);
    assert.match(petRuntime, /new EventSource\(this\.authUrl/);
  });
});
