import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAgyEnvelope,
  parseAgyModelsOutput,
} from '../electron/qa/antigravityQa.ts';

describe('antigravityQa helpers', () => {
  it('parses clean agy JSON envelope with structured_output', () => {
    const raw = JSON.stringify({
      status: 'SUCCESS',
      response: '{"status":"approved"}',
      structured_output: {
        status: 'approved',
        score: 94,
        checks: {
          color_match: true,
          fabric_and_fit: true,
          details_match: true,
          faceless_framing: true,
          hands_and_anatomy: true,
          no_text_or_artifacts: true,
        },
        issues: [],
        retry_instruction: '',
      },
    });
    const env = parseAgyEnvelope(raw);
    assert.equal(env.status, 'SUCCESS');
    assert.equal((env.structuredOutput as { score: number }).score, 94);
  });

  it('extracts JSON envelope even when preceded by diagnostic log lines', () => {
    const raw = 'Fetching session...\r\n{"status":"SUCCESS","response":"ok","structured_output":{"ok":true}}\r\n';
    const env = parseAgyEnvelope(raw);
    assert.equal(env.status, 'SUCCESS');
    assert.deepEqual(env.structuredOutput, { ok: true });
  });

  it('throws clear error on empty or non-JSON stdout', () => {
    assert.throws(() => parseAgyEnvelope('   '), /saída vazia/);
    assert.throws(() => parseAgyEnvelope('plain text error'), /não é JSON válido/);
  });

  it('parses agy models tab-separated output ignoring headers', () => {
    const raw = [
      'Fetching available models...',
      'gemini-4-hydrogen-medium\tGemini Hydrogen (Medium)',
      'gemini-4-neon-high\tGemini Neon (High)',
      '',
    ].join('\r\n');
    const models = parseAgyModelsOutput(raw);
    assert.deepEqual(models, [
      { id: 'gemini-4-hydrogen-medium', label: 'Gemini Hydrogen (Medium)' },
      { id: 'gemini-4-neon-high', label: 'Gemini Neon (High)' },
    ]);
  });
});
