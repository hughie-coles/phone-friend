import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify from 'fastify';
import { SessionRegistry } from '../../src/backend/calls/session-registry.js';
import { PublisherRegistry } from '../../src/backend/events/event-publisher.js';
import { CallSession } from '../../src/backend/calls/call-session.js';
import { controlRoute } from '../../src/backend/api/routes/control.js';
import { MockTelephonyAdapter } from '../../mocks/telephony/mock-telephony-adapter.js';

let server: ReturnType<typeof Fastify>;
let sessions: SessionRegistry;
let publishers: PublisherRegistry;
let telephony: MockTelephonyAdapter;

beforeAll(async () => {
  server = Fastify();
  sessions = new SessionRegistry();
  publishers = new PublisherRegistry();
  telephony = new MockTelephonyAdapter();
  await server.register(controlRoute, { sessions, publishers, telephony });
  await server.ready();
});

afterAll(() => server.close());

function makeActiveSession(): CallSession {
  const session = new CallSession({
    destination: '+14165551234', from: '+14165550000', voice: 'alloy',
    objective: 'Test', disclosure: false, transcript: true, recording: false,
    maxDurationSeconds: 1800, greetingTimeoutSeconds: 2, postTurnSilenceSeconds: 5,
    captionMode: 'final',
  });
  session.transitionTo('DIALING');
  session.transitionTo('RINGING');
  session.transitionTo('ANSWERED');
  session.transitionTo('ACTIVE');
  return session;
}

describe('POST /v1/calls/:callId/control', () => {
  it('returns 404 for unknown call', async () => {
    const res = await server.inject({
      method: 'POST', url: '/v1/calls/call_unknown/control',
      payload: { action: 'hangup' },
    });
    expect(res.statusCode).toBe(404);
  });

  it('hangs up active call and returns 202', async () => {
    const session = makeActiveSession();
    sessions.add(session);
    publishers.create(session.callId);

    const res = await server.inject({
      method: 'POST', url: `/v1/calls/${session.callId}/control`,
      payload: { action: 'hangup' },
    });
    expect(res.statusCode).toBe(202);
    expect(session.state).toBe('COMPLETED');
    expect(session.endReason).toBe('operator_hangup');
  });

  it('returns 409 for terminal call', async () => {
    const session = new CallSession({
      destination: '+14165551234', from: '+14165550000', voice: 'alloy',
      objective: 'Test', disclosure: false, transcript: true, recording: false,
      maxDurationSeconds: 1800, greetingTimeoutSeconds: 2, postTurnSilenceSeconds: 5,
      captionMode: 'final',
    });
    session.transitionTo('DIALING');
    session.transitionTo('FAILED', 'provider_error');
    sessions.add(session);
    publishers.create(session.callId);

    const res = await server.inject({
      method: 'POST', url: `/v1/calls/${session.callId}/control`,
      payload: { action: 'hangup' },
    });
    expect(res.statusCode).toBe(409);
  });

  it('returns 400 for unknown action', async () => {
    const session = makeActiveSession();
    sessions.add(session);
    publishers.create(session.callId);

    const res = await server.inject({
      method: 'POST', url: `/v1/calls/${session.callId}/control`,
      payload: { action: 'unknown_action' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 for missing action', async () => {
    const session = makeActiveSession();
    sessions.add(session);
    publishers.create(session.callId);

    const res = await server.inject({
      method: 'POST', url: `/v1/calls/${session.callId}/control`,
      payload: {},
    });
    expect(res.statusCode).toBe(400);
  });
});
