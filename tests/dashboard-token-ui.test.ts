import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';

describe('Dashboard token UI contract', () => {
  test('dashboard frontend keeps tokens in page memory and attaches them only to request headers', () => {
    const html = fs.readFileSync(path.join(process.cwd(), 'dashboard', 'index.html'), 'utf-8');
    const petRuntime = fs.readFileSync(path.join(process.cwd(), 'dashboard', 'pet-runtime.js'), 'utf-8');

    assert.match(html, /id="dashboard-token-input"/);
    assert.doesNotMatch(html, /xiaoba\.dashboard\.apiToken/);
    assert.match(html, /headers\['X-XiaoBa-Token'\]\s*=\s*token/);
    assert.match(html, /openDashboardEventStream\(API\+'\/api\/room\/events/);
    assert.doesNotMatch(html, /token=' \+ encodeURIComponent/);
    assert.match(html, /new XiaoBaPetRuntime\.PetClient\(\{ api: API, tokenProvider: getDashboardToken \}\)/);

    assert.match(petRuntime, /tokenProvider/);
    assert.match(petRuntime, /'X-XiaoBa-Token': token/);
    assert.match(petRuntime, /fetch\(this\.api \+ '\/api\/pet\/events/);
    assert.doesNotMatch(petRuntime, /authUrl\(/);
  });

  test('skill store escapes registry metadata and does not build executable inline handlers', () => {
    const html = fs.readFileSync(path.join(process.cwd(), 'dashboard', 'index.html'), 'utf-8');

    assert.match(html, /escapeHtml\(i\.description\|\|''\)/);
    assert.match(html, /data-name="'\+escapeHtml\(i\.name\)/);
    assert.match(html, /querySelectorAll\('\.install-store-skill'\)/);
    assert.doesNotMatch(html, /onclick="installSkill/);
  });
});
