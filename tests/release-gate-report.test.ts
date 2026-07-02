import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

describe('release gate report', () => {
  test('writes an enhanced report with environment, summaries, and output tails', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-release-gate-'));
    const reportPath = path.join(root, 'gate-report.json');
    const productScorecardPath = path.join(root, 'product-scorecard.json');
    const productScorecard = {
      version: 1,
      runId: 'product-report-test',
      lane: 'quick',
      status: 'pass',
      cases: [
        { id: 'cli-basic-delivery', status: 'pass', riskLevel: 'low', verifiers: [] },
        { id: 'validation-failed-product-flow', status: 'pass', riskLevel: 'medium', verifiers: [] },
      ],
      summary: {
        qualityAreas: {
          delivery: { total: 2, passed: 2, failed: 0 },
          validation: { total: 1, passed: 1, failed: 0 },
        },
        baselineDiff: {
          status: 'pass',
          missingCases: [],
          verifierRegressions: [],
          durationRegressions: [],
        },
      },
    };
    const steps = [
      {
        id: 'docs_gate',
        command: [
          process.execPath,
          '-e',
          'console.log("docs gate passed: 81 checks")',
        ],
      },
      {
        id: 'replay_smoke',
        command: [
          process.execPath,
          '-e',
          'console.log("replay_smoke: status=pass\\ncases=3\\npassed=3\\nfailed=0")',
        ],
      },
      {
        id: 'replay_agent_session',
        command: [
          process.execPath,
          '-e',
          'console.log("replay_agent_session: status=pass\\ncases=1\\npassed=1\\nfailed=0")',
        ],
      },
      {
        id: 'replay_product',
        command: [
          process.execPath,
          '-e',
          'const fs=require("fs"); const scorecard=JSON.parse(process.argv[1]); fs.writeFileSync(process.argv[2], JSON.stringify(scorecard)); console.log("replay_product: status=pass\\nlane=quick\\ncases=3\\npassed=3\\nfailed=0\\nbaseline_status=pass\\nbaseline_run=product-baseline-quick-2026-06-04\\nbaseline_missing_cases=0\\nbaseline_verifier_regressions=0\\nbaseline_duration_regressions=0\\nscorecard="+process.argv[2])',
          JSON.stringify(productScorecard),
          productScorecardPath,
        ],
      },
      {
        id: 'test',
        command: [
          process.execPath,
          '-e',
          'console.log("tests 203\\nsuites 61\\npass 203\\nfail 0")',
        ],
      },
    ];

    try {
      const result = spawnSync(
        process.execPath,
        ['scripts/release-gate.mjs', '--quick', '--out', reportPath],
        {
          cwd: process.cwd(),
          encoding: 'utf-8',
          env: {
            ...process.env,
            XIAOBA_RELEASE_GATE_STEPS_JSON: JSON.stringify(steps),
          },
        },
      );

      assert.equal(result.status, 0, result.stderr || result.stdout);
      assert.match(result.stdout, /release-gate] passed/);

      const report = JSON.parse(fs.readFileSync(reportPath, 'utf-8'));
      assert.equal(report.version, 2);
      assert.equal(report.commandSource, 'env_override');
      assert.equal(report.summary.totalSteps, 5);
      assert.equal(report.summary.passedSteps, 5);
      assert.equal(report.environment.node, process.version);
      assert.equal(report.environment.platform, process.platform);
      assert.equal(report.results[0].outputSummary.checks, 81);
      assert.equal(report.results[1].outputSummary.cases, 3);
      assert.equal(report.results[1].outputSummary.failed, 0);
      assert.equal(report.results[2].outputSummary.cases, 1);
      assert.equal(report.results[2].outputSummary.failed, 0);
      assert.equal(report.results[3].outputSummary.cases, 3);
      assert.equal(report.results[3].outputSummary.failed, 0);
      assert.equal(report.results[3].outputSummary.lane, 'quick');
      assert.equal(report.results[3].outputSummary.baselineStatus, 'pass');
      assert.equal(report.results[3].outputSummary.baselineMissingCases, 0);
      assert.equal(report.results[3].outputSummary.baselineVerifierRegressions, 0);
      assert.equal(report.results[3].outputSummary.qualityAreas.delivery.passed, 2);
      assert.equal(report.results[3].outputSummary.riskLevels.low, 1);
      assert.equal(report.results[3].outputSummary.riskLevels.medium, 1);
      assert.equal(report.results[3].outputSummary.baselineDiff.status, 'pass');
      assert.equal(report.results[4].outputSummary.tests, 203);
      assert.equal(report.results[4].outputSummary.fail, 0);
      assert.match(report.results[0].stdoutTail, /docs gate passed/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
