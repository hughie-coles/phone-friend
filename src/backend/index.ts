// src/backend/index.ts
import Fastify from 'fastify';
import { SessionRegistry } from './calls/session-registry.js';
import { PublisherRegistry } from './events/event-publisher.js';
import { PolicyEngine } from './policy/policy-engine.js';
import { callsRoute } from './api/routes/calls.js';
import { eventsRoute } from './api/routes/events.js';
import { controlRoute } from './api/routes/control.js';
import { AnthropicRuntime } from './runtime/anthropic-runtime.js';
import type { TelephonyAdapter } from './telephony/telephony-adapter.js';
import type { SpeechAdapter } from './speech/speech-adapter.js';

const USE_MOCKS = process.env.USE_MOCKS !== 'false';

async function start() {
  const fastify = Fastify({ logger: { level: process.env.PHONE_FRIEND_LOG_LEVEL ?? 'info' } });

  const sessions = new SessionRegistry();
  const publishers = new PublisherRegistry();

  const policy = new PolicyEngine({
    allowlistMode: process.env.PHONE_FRIEND_ALLOWLIST_MODE === 'true',
    recordingAllowed: process.env.PHONE_FRIEND_RECORDING_ALLOWED !== 'false',
  });

  if (!USE_MOCKS) {
    throw new Error('Real providers not configured for Phase A');
  }

  // Dynamic imports for mocks (located outside src/ root — paths computed to avoid rootDir TS error)
  const mocksBase = new URL('../../../mocks', import.meta.url).pathname;
  const { MockTelephonyAdapter } = await import(`${mocksBase}/telephony/mock-telephony-adapter.js`) as
    { MockTelephonyAdapter: new () => TelephonyAdapter };
  const { MockSpeechAdapter } = await import(`${mocksBase}/speech/mock-speech-adapter.js`) as
    { MockSpeechAdapter: new () => SpeechAdapter };

  const telephony = new MockTelephonyAdapter();
  const speech = new MockSpeechAdapter();
  const runtime = new AnthropicRuntime();

  const backendBaseUrl = process.env.PHONE_FRIEND_BACKEND_BASE_URL ?? 'http://localhost:3000';

  await fastify.register(callsRoute, { sessions, publishers, policy, telephony, speech, runtime, backendBaseUrl });
  await fastify.register(eventsRoute, { sessions, publishers });
  await fastify.register(controlRoute, { sessions, publishers, telephony });

  const port = parseInt(process.env.PORT ?? '3000');
  await fastify.listen({ port, host: '0.0.0.0' });
  console.log(`Phone Friend backend running on port ${port}`);
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
