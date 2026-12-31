import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { validateQaResult } from '../electron/qa/geminiQa.ts';

const ALL_TRUE_CHECKS = {
  color_match: true,
  fabric_and_fit: true,
  details_match: true,
  faceless_framing: true,
  hands_and_anatomy: true,
  no_text_or_artifacts: true,
};

describe('validateQaResult', () => {
  it('accepts valid approved JSON string (including markdown fences) and clears retry_instruction', () => {
    const raw = [
      '```json',
      JSON.stringify({
        status: 'approved',
        score: 94.6,
        checks: ALL_TRUE_CHECKS,
        issues: [],
        retry_instruction: 'Should be cleared when approved',
        model: 'gemini-2.5-flash',
      }),
      '```',
    ].join('\n');

    const result = validateQaResult(raw);
    assert.equal(result.status, 'approved');
    assert.equal(result.score, 95);
    assert.deepEqual(result.checks, ALL_TRUE_CHECKS);
    assert.deepEqual(result.issues, []);
    assert.equal(result.retry_instruction, '');
    assert.equal(result.model, 'gemini-2.5-flash');
    assert.ok(!Number.isNaN(Date.parse(result.evaluatedAt)));
  });

  it('clamps out-of-range scores and falls back safely for missing fields', () => {
    const high = validateQaResult({
      status: 'approved',
      score: 180,
      checks: ALL_TRUE_CHECKS,
    });
    assert.equal(high.score, 100);
    assert.equal(high.status, 'approved');

    const negative = validateQaResult({
      status: 'retry',
      score: -25,
      checks: { color_match: true },
    });
    assert.equal(negative.score, 0);
    assert.equal(negative.checks.color_match, true);
    assert.equal(negative.checks.faceless_framing, false);
    assert.equal(negative.checks.hands_and_anatomy, false);
    assert.equal(negative.status, 'retry');
    assert.ok(negative.issues.length > 0, 'should auto-populate Portuguese issues');
    assert.ok(negative.retry_instruction.length > 0, 'should auto-populate English retry instruction');

    const missing = validateQaResult({});
    assert.equal(missing.score, 0);
    assert.equal(missing.status, 'retry');
    assert.equal(missing.checks.color_match, false);
    assert.equal(missing.issues.length, 6);
  });

  it('returns manual_review on invalid JSON or non-object input', () => {
    for (const badInput of ['not valid json {', null, undefined, 42, ['array']]) {
      const result = validateQaResult(badInput);
      assert.equal(result.status, 'manual_review');
      assert.equal(result.score, 0);
      assert.ok(result.issues.length > 0);
      assert.equal(result.checks.color_match, false);
      assert.equal(result.checks.faceless_framing, false);
    }
  });

  it('downgrades approved to retry when any critical check fails and keeps PT issues + EN retry_instruction', () => {
    const result = validateQaResult({
      status: 'approved',
      score: 96,
      checks: {
        ...ALL_TRUE_CHECKS,
        faceless_framing: false,
        color_match: false,
      },
      issues: ['Rosto ficou visível no topo.', 'Cor vinho ficou mais clara que a foto real.'],
      retry_instruction: 'Crop strictly below the chin and deepen the burgundy hue.',
    });

    assert.equal(result.status, 'retry');
    assert.equal(result.checks.faceless_framing, false);
    assert.equal(result.checks.color_match, false);
    assert.deepEqual(result.issues, [
      'Rosto ficou visível no topo.',
      'Cor vinho ficou mais clara que a foto real.',
    ]);
    assert.equal(
      result.retry_instruction,
      'Crop strictly below the chin and deepen the burgundy hue.'
    );
  });

  it('preserves manual_review status even if some checks pass', () => {
    const result = validateQaResult({
      status: 'manual_review',
      score: 52,
      checks: {
        ...ALL_TRUE_CHECKS,
        details_match: false,
      },
      issues: ['Bolso traseiro ambíguo na foto real.'],
      retry_instruction: '',
    });

    assert.equal(result.status, 'manual_review');
    assert.equal(result.issues[0], 'Bolso traseiro ambíguo na foto real.');
  });
});

describe('config/flow-selectors.json', () => {
  it('has valid JSON structure, Flow URL, timeouts, auth/captcha patterns, and required workspace selectors', async () => {
    const configPath = path.resolve(import.meta.dirname, '..', 'config', 'flow-selectors.json');
    const raw = await fs.readFile(configPath, 'utf8');
    assert.doesNotMatch(raw, /\r\n/, 'flow-selectors.json must use LF line endings');

    const config = JSON.parse(raw) as Record<string, unknown>;
    assert.equal(typeof config.version, 'string');
    assert.equal(typeof config.flowUrl, 'string');
    const parsedUrl = new URL(config.flowUrl as string);
    assert.equal(parsedUrl.protocol, 'https:');
    assert.match(parsedUrl.hostname, /(flow\.google\.com|labs\.google)$/);

    const timeouts = config.timeouts as Record<string, unknown>;
    for (const key of ['navigationMs', 'elementMs', 'generationMs', 'pollIntervalMs']) {
      assert.equal(typeof timeouts[key], 'number', `timeouts.${key} must be a number`);
      assert.ok((timeouts[key] as number) > 0, `timeouts.${key} must be > 0`);
    }

    const auth = config.auth as Record<string, unknown>;
    for (const key of ['signedOutUrlPatterns', 'signedOutSelectors', 'captchaSelectors']) {
      const list = auth[key];
      assert.ok(Array.isArray(list) && list.length > 0, `auth.${key} must be a non-empty array`);
      assert.ok(
        list.every((item) => typeof item === 'string' && item.trim().length > 0),
        `auth.${key} must contain non-empty strings`
      );
    }

    const requiredWorkspaceKeys = [
      'dismissPopupButtons',
      'newProjectButton',
      'modeTabImage',
      'modelSelectorTrigger',
      'modelOptionNanoBanana3',
      'aspectRatioTrigger',
      'aspectRatio916Option',
      'attachButton',
      'uploadMenuOption',
      'fileInput',
      'promptTextarea',
      'generateButton',
      'generatingIndicators',
      'resultImages',
      'downloadButton',
      'errorBanner',
    ];

    const workspace = config.workspace as Record<string, unknown>;
    for (const key of requiredWorkspaceKeys) {
      const list = workspace[key];
      assert.ok(Array.isArray(list) && list.length > 0, `workspace.${key} must be a non-empty array`);
      assert.ok(
        list.every((item) => typeof item === 'string' && item.trim().length > 0),
        `workspace.${key} must contain non-empty strings`
      );
    }
  });
});
