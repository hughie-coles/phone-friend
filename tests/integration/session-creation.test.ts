import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify from 'fastify';
import { SessionRegistry } from '../../src/backend/calls/session-registry.js';
import { PublisherRegistry } from '../../src/backend/events/event-publisher.js';
import { PolicyEngine } from '../../src/backend/policy/policy-engine.js';
import { callsRoute } from '../../src/backend/api/routes/calls.js';
import { MockTelephonyAdapter } from '../../mocks/telephony/mock-telephony-adapter.js';
import { MockSpeechAdapter } from '../../mocks/speech/mock-speech-adapter.js';
import { MockConversationRuntime } from '../../mocks/runtime/mock-conversation-runtime.js';

let server: ReturnType<typeof Fastify>;
let sessions: SessionRegistry;
let publishers: PublisherRegistry;
let telephony: MockTelephonyAdapter;

beforeAll(async () => {
  server = Fastify();
  sessions = new SessionRegistry();
  publishers = new PublisherRegistry();
  telephony = new MockTelephonyAdapter();

  await server.register(callsRoute, {
    sessions, publishers,
    policy: new PolicyEngine({ allowlistMode: false, recordingAllowed: true }),
    telephony,
    speech: new MockSpeechAdapter(),
    runtime: new MockConversationRuntime(),
    backendBaseUrl: 'http://localhost',
  });

  await server.ready();
});

afterAll(() => server.close());

const validBody = {
  destination: '+14165551234', from: '+14165550000', voice: 'alloy',
  objective: 'Ask if they want a demo.',
  disclosure: false, transcript: true, recording: false,
  max_duration_seconds: 1800, greeting_timeout_seconds: 2,
  post_turn_silence_seconds: 5, caption_mode: 'final',
};

describe('POST /v1/calls', () => {
  it('returns 201 with call_id on valid request', async () => {
    const res = await server.inject({ method: 'POST', url: '/v1/calls', payload: validBody });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.call_id).toMatch(/^call_/);
    expect(body.state).toBe('VALIDATING');
    expect(body.events_url).toMatch(/\/v1\/calls\/.+\/events/);
    expect(body.control_url).toMatch(/\/v1\/calls\/.+\/control/);
  });

  it('returns 400 for empty objective', async () => {
    const res = await server.inject({
      method: 'POST', url: '/v1/calls',
      payload: { ...validBody, objective: '' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('invalid_request');
  });

  it('returns 400 for invalid destination', async () => {
    const res = await server.inject({
      method: 'POST', url: '/v1/calls',
      payload: { ...validBody, destination: '4165551234' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 403 when allowlist blocks destination', async () => {
    const restrictedServer = Fastify();
    await restrictedServer.register(callsRoute, {
      sessions: new SessionRegistry(), publishers: new PublisherRegistry(),
      policy: new PolicyEngine({ allowlistMode: true, allowlist: new Set(), recordingAllowed: true }),
      telephony: new MockTelephonyAdapter(),
      speech: new MockSpeechAdapter(),
      runtime: new MockConversationRuntime(),
      backendBaseUrl: 'http://localhost',
    });
    const res = await restrictedServer.inject({ method: 'POST', url: '/v1/calls', payload: validBody });
    expect(res.statusCode).toBe(403);
    await restrictedServer.close();
  });

  it('returns 403 when recording is blocked', async () => {
    const noRecordServer = Fastify();
    await noRecordServer.register(callsRoute, {
      sessions: new SessionRegistry(), publishers: new PublisherRegistry(),
      policy: new PolicyEngine({ allowlistMode: false, recordingAllowed: false }),
      telephony: new MockTelephonyAdapter(),
      speech: new MockSpeechAdapter(),
      runtime: new MockConversationRuntime(),
      backendBaseUrl: 'http://localhost',
    });
    const res = await noRecordServer.inject({
      method: 'POST', url: '/v1/calls',
      payload: { ...validBody, recording: true },
    });
    expect(res.statusCode).toBe(403);
    await noRecordServer.close();
  });
});
