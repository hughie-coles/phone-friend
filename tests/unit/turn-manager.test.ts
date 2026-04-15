import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TurnManager } from '../../src/backend/runtime/turn-manager.js';

function makeTurnManager(greetingTimeout = 0.05, silenceTimeout = 0.05) {
  const onGenerate = vi.fn().mockResolvedValue('Hello, how can I help?');
  const onSpeak = vi.fn().mockResolvedValue(undefined);
  const onInterrupt = vi.fn();
  const onSilenceReprompt = vi.fn().mockResolvedValue(undefined);
  const onEndCall = vi.fn();

  const tm = new TurnManager(
    { greetingTimeoutSeconds: greetingTimeout, postTurnSilenceSeconds: silenceTimeout },
    { onGenerate, onSpeak, onInterrupt, onSilenceReprompt, onEndCall },
  );
  return { tm, onGenerate, onSpeak, onInterrupt, onSilenceReprompt, onEndCall };
}

describe('TurnManager — greeting timeout', () => {
  it('triggers generation after greeting window expires with no input', async () => {
    const { tm, onGenerate } = makeTurnManager(0.02);
    tm.startGreetingWindow();
    await new Promise(r => setTimeout(r, 50));
    expect(onGenerate).toHaveBeenCalledWith('greeting_timeout', expect.any(String));
    tm.dispose();
  });

  it('does not trigger greeting_timeout if callee speaks during window', async () => {
    const { tm, onGenerate } = makeTurnManager(0.1);
    tm.startGreetingWindow();
    await tm.onCalleeUtterance('Hello', true);
    await new Promise(r => setTimeout(r, 150));
    expect(onGenerate).toHaveBeenCalledWith('callee_utterance', expect.any(String));
    expect(onGenerate).not.toHaveBeenCalledWith('greeting_timeout', expect.any(String));
    tm.dispose();
  });
});

describe('TurnManager — callee utterance', () => {
  it('triggers generation on callee utterance', async () => {
    const { tm, onGenerate } = makeTurnManager(0.5);
    await tm.onCalleeUtterance('Are you there?', false);
    expect(onGenerate).toHaveBeenCalledWith('callee_utterance', expect.any(String));
    tm.dispose();
  });
});

describe('TurnManager — silence reprompt', () => {
  it('fires silence reprompt once after turn completes', async () => {
    const { tm, onSilenceReprompt } = makeTurnManager(0.5, 0.02);
    await tm.onCalleeUtterance('test', false);
    await new Promise(r => setTimeout(r, 80));
    expect(onSilenceReprompt).toHaveBeenCalledTimes(1);
    tm.dispose();
  });

  it('does not fire second silence reprompt for same turn', async () => {
    const { tm, onSilenceReprompt } = makeTurnManager(0.5, 0.02);
    await tm.onCalleeUtterance('test', false);
    await new Promise(r => setTimeout(r, 150));
    expect(onSilenceReprompt).toHaveBeenCalledTimes(1);
    tm.dispose();
  });
});
