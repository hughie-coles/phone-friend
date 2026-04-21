import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { AnthropicRuntime } from '../../src/backend/runtime/anthropic-runtime.js';
import { OpenRouterRuntime } from '../../src/backend/runtime/openrouter-runtime.js';
import { createRuntime } from '../../src/backend/runtime/create-runtime.js';

describe('createRuntime', () => {
  beforeAll(() => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key');
    vi.stubEnv('OPENROUTER_API_KEY', 'test-key');
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it('returns OpenRouterRuntime for "openrouter"', () => {
    expect(createRuntime('openrouter')).toBeInstanceOf(OpenRouterRuntime);
  });

  it('returns AnthropicRuntime for "anthropic"', () => {
    expect(createRuntime('anthropic')).toBeInstanceOf(AnthropicRuntime);
  });

  it('defaults to OpenRouterRuntime when LLM_PROVIDER is unset', () => {
    const saved = process.env.LLM_PROVIDER;
    delete process.env.LLM_PROVIDER;
    try {
      expect(createRuntime()).toBeInstanceOf(OpenRouterRuntime);
    } finally {
      if (saved !== undefined) process.env.LLM_PROVIDER = saved;
    }
  });

  it('throws for unknown provider', () => {
    expect(() => createRuntime('gemini')).toThrow('Unknown LLM_PROVIDER "gemini"');
  });
});
