// tests/e2e/call-flow.test.ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify from 'fastify';
import EventSource from 'eventsource';
import { SessionRegistry } from '../../src/backend/calls/session-registry.js';
import { PublisherRegistry } from '../../src/backend/events/event-publisher.js';
import { PolicyEngine } from '../../src/backend/policy/policy-engine.js';
import { callsRoute } from '../../src/backend/api/routes/calls.js';
import { eventsRoute } from '../../src/backend/api/routes/events.js';
import { controlRoute } from '../../src/backend/api/routes/control.js';
import { MockTelephonyAdapter } from '../../mocks/telephony/mock-telephony-adapter.js';
import { MockSpeechAdapter } from '../../mocks/speech/mock-speech-adapter.js';
import { MockConversationRuntime } from '../../mocks/runtime/mock-conversation-runtime.js';
import type { CallEvent } from '../../src/shared/schema/events.js';

let server: ReturnType<typeof Fastify>;
let address: string;
let sessions: SessionRegistry;
let publishers: PublisherRegistry;
let telephony: MockTelephonyAdapter;
let speech: MockSpeechAdapter;
let runtime: MockConversationRuntime;

beforeAll(async () => {
  server = Fastify();
  sessions = new SessionRegistry();
  publishers = new PublisherRegistry();
  telephony = new MockTelephonyAdapter();
  speech = new MockSpeechAdapter();
  runtime = new MockConversationRuntime();

  const policy = new PolicyEngine({ allowlistMode: false, recordingAllowed: true });

  await server.register(callsRoute, {
    sessions, publishers, policy, telephony, speech, runtime,
    backendBaseUrl: 'http://localhost',
  });
  await server.register(eventsRoute, { sessions, publishers });
  await server.register(controlRoute, { sessions, publishers, telephony });

  address = await server.listen({ port: 0, host: '127.0.0.1' });
});

afterAll(() => server.close());

const validBody = {
  destination: '+14165551234', from: '+14165550000', voice: 'alloy',
  objective: 'Ask if they are available for a demo.',
  disclosure: false, transcript: true, recording: false,
  max_duration_seconds: 1800, greeting_timeout_seconds: 2,
  post_turn_silence_seconds: 5, caption_mode: 'final',
};

describe('E2E: call session creation and event stream', () => {
  it('creates a call and receives call.state_changed(DIALING) via SSE', async () => {
    const res = await fetch(`${address}/v1/calls`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validBody),
    });
    expect(res.status).toBe(201);
    const { call_id, events_url } = await res.json() as { call_id: string; events_url: string };

    const events: CallEvent[] = [];
    await new Promise<void>((resolve, reject) => {
      const es = new EventSource(`${address}${events_url}`);
      const timeout = setTimeout(() => { es.close(); reject(new Error('timeout waiting for DIALING event')); }, 3000);

      es.onmessage = (e) => {
        const event = JSON.parse(e.data as string) as CallEvent;
        events.push(event);
        if (event.type === 'call.state_changed' && event.state === 'DIALING') {
          clearTimeout(timeout);
          es.close();
          resolve();
        }
      };
      es.onerror = () => { clearTimeout(timeout); es.close(); reject(new Error('SSE error')); };
    });

    expect(events.some(e => e.type === 'call.state_changed' && (e as { state: string }).state === 'DIALING')).toBe(true);
  });

  it('receives state progression: DIALING → RINGING → ANSWERED via SSE', async () => {
    const res = await fetch(`${address}/v1/calls`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validBody),
    });
    const { events_url } = await res.json() as { events_url: string };

    const states: string[] = [];
    await new Promise<void>((resolve, reject) => {
      const es = new EventSource(`${address}${events_url}`);
      const timeout = setTimeout(() => { es.close(); reject(new Error('timeout waiting for ANSWERED')); }, 3000);

      es.onmessage = (e) => {
        const event = JSON.parse(e.data as string) as CallEvent;
        if (event.type === 'call.state_changed') {
          states.push(event.state);
          if (event.state === 'ANSWERED' || event.state === 'ACTIVE') {
            clearTimeout(timeout);
            es.close();
            resolve();
          }
        }
      };
      es.onerror = () => { clearTimeout(timeout); es.close(); reject(new Error('SSE error')); };
    });

    expect(states).toContain('DIALING');
    expect(states).toContain('RINGING');
  });

  it('operator hangup transitions call to COMPLETED via control endpoint', async () => {
    const res = await fetch(`${address}/v1/calls`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validBody),
    });
    const { call_id, control_url, events_url } = await res.json() as {
      call_id: string; control_url: string; events_url: string;
    };

    // Wait for at least DIALING state
    await new Promise<void>((resolve, reject) => {
      const es = new EventSource(`${address}${events_url}`);
      const timeout = setTimeout(() => { es.close(); reject(new Error('timeout')); }, 3000);
      es.onmessage = (e) => {
        const ev = JSON.parse(e.data as string) as CallEvent;
        if (ev.type === 'call.state_changed' && ev.state === 'DIALING') {
          clearTimeout(timeout);
          es.close();
          resolve();
        }
      };
      es.onerror = () => { clearTimeout(timeout); es.close(); reject(new Error('SSE error')); };
    });

    // Send hangup
    const hangup = await fetch(`${address}${control_url}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'hangup' }),
    });
    expect(hangup.status).toBe(202);

    const session = sessions.get(call_id);
    expect(session?.state).toBe('COMPLETED');
    expect(session?.endReason).toBe('operator_hangup');
  });

  it('receives call.ended event via SSE after operator hangup', async () => {
    const res = await fetch(`${address}/v1/calls`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validBody),
    });
    const { call_id, control_url, events_url } = await res.json() as {
      call_id: string; control_url: string; events_url: string;
    };

    // Collect all events until call.ended
    const events: CallEvent[] = [];
    const eventsPromise = new Promise<void>((resolve, reject) => {
      const es = new EventSource(`${address}${events_url}`);
      const timeout = setTimeout(() => { es.close(); reject(new Error('timeout waiting for call.ended')); }, 5000);

      es.onmessage = (e) => {
        const event = JSON.parse(e.data as string) as CallEvent;
        events.push(event);
        if (event.type === 'call.ended') {
          clearTimeout(timeout);
          es.close();
          resolve();
        }
      };
      es.onerror = () => { clearTimeout(timeout); es.close(); reject(new Error('SSE error')); };
    });

    // Wait for DIALING then send hangup
    await new Promise<void>((resolve) => {
      const check = setInterval(() => {
        if (events.some(e => e.type === 'call.state_changed' && (e as { state: string }).state === 'DIALING')) {
          clearInterval(check);
          resolve();
        }
      }, 10);
    });

    await fetch(`${address}${control_url}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'hangup' }),
    });

    await eventsPromise;

    const endedEvent = events.find(e => e.type === 'call.ended') as { type: 'call.ended'; end_reason: string; state: string } | undefined;
    expect(endedEvent).toBeDefined();
    expect(endedEvent?.end_reason).toBe('operator_hangup');
    expect(endedEvent?.state).toBe('COMPLETED');
  });
});
