# Phone Friend — Phase B: Real Providers

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace mock telephony and speech adapters with real Twilio (Media Streams) and ElevenLabs (TTS + STT) providers so the system works with live phone calls.

**Architecture:** TwilioAdapter registers its own Fastify routes (TwiML, status callback, WebSocket) via `registerRoutes()` and fires `onEvent` callbacks into the existing MediaRuntime. ElevenLabsSpeechAdapter wires ElevenLabs TTS (HTTP streaming) and STT (WebSocket) into the existing SpeechAdapter interface. Both adapters satisfy the interfaces Phase A defined — no changes to MediaRuntime, TurnManager, or API routes.

**Tech Stack:** Twilio Node SDK (`twilio`), ElevenLabs HTTP streaming TTS, ElevenLabs WebSocket STT, `@fastify/websocket` v8, `ws` WebSocket client, TypeScript 5.4 NodeNext ESM

**Spec:** `docs/superpowers/specs/2026-04-14-phone-friend-design.md`

---

## File Map

```
src/backend/telephony/twilio/
  twilio-normalizer.ts          — normalize Twilio status strings → TelephonyCallEvent types
  twilio-adapter.ts             — TelephonyAdapter impl with registerRoutes()

src/backend/speech/elevenlabs/
  elevenlabs-tts.ts             — ElevenLabs TTS client (HTTP streaming → AsyncGenerator<Buffer>)
  elevenlabs-stt.ts             — ElevenLabs STT client (WebSocket, manages reconnect)
  elevenlabs-speech-adapter.ts  — SpeechAdapter impl composing TTS + STT

src/backend/index.ts            — wire real providers when USE_MOCKS=false

tests/unit/
  twilio-normalizer.test.ts
  elevenlabs-tts.test.ts
  elevenlabs-stt.test.ts
```

---

## Task 1: Twilio Normalizer

**Files:**
- Create: `src/backend/telephony/twilio/twilio-normalizer.ts`
- Create: `tests/unit/twilio-normalizer.test.ts`

- [ ] **Step 1: Write failing tests**

```typescript
// tests/unit/twilio-normalizer.test.ts
import { describe, it, expect } from 'vitest';
import { normalizeTwilioStatus } from '../../../src/backend/telephony/twilio/twilio-normalizer.js';

describe('normalizeTwilioStatus', () => {
  it('maps in-progress to answered', () => {
    expect(normalizeTwilioStatus('in-progress')).toEqual({ type: 'answered' });
  });

  it('maps ringing to ringing', () => {
    expect(normalizeTwilioStatus('ringing')).toEqual({ type: 'ringing' });
  });

  it('maps busy to busy', () => {
    expect(normalizeTwilioStatus('busy')).toEqual({ type: 'busy' });
  });

  it('maps no-answer to no_answer', () => {
    expect(normalizeTwilioStatus('no-answer')).toEqual({ type: 'no_answer' });
  });

  it('maps completed to completed', () => {
    expect(normalizeTwilioStatus('completed')).toEqual({ type: 'completed' });
  });

  it('maps failed to failed with message', () => {
    expect(normalizeTwilioStatus('failed', 'Something went wrong')).toEqual({
      type: 'failed',
      message: 'Something went wrong',
    });
  });

  it('maps failed without message', () => {
    expect(normalizeTwilioStatus('failed')).toEqual({ type: 'failed' });
  });

  it('returns undefined for unknown statuses', () => {
    expect(normalizeTwilioStatus('queued')).toBeUndefined();
    expect(normalizeTwilioStatus('initiated')).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run — expect FAIL**

```bash
npm test tests/unit/twilio-normalizer.test.ts
```
Expected: FAIL — "Cannot find module"

- [ ] **Step 3: Implement**

```typescript
// src/backend/telephony/twilio/twilio-normalizer.ts
import type { TelephonyCallEvent } from '../../telephony-adapter.js';

export function normalizeTwilioStatus(
  status: string,
  errorMessage?: string,
): TelephonyCallEvent | undefined {
  switch (status) {
    case 'ringing':   return { type: 'ringing' };
    case 'in-progress': return { type: 'answered' };
    case 'busy':      return { type: 'busy' };
    case 'no-answer': return { type: 'no_answer' };
    case 'completed': return { type: 'completed' };
    case 'failed':    return errorMessage ? { type: 'failed', message: errorMessage } : { type: 'failed' };
    default:          return undefined;
  }
}
```

- [ ] **Step 4: Run — expect PASS**

```bash
npm test tests/unit/twilio-normalizer.test.ts
```
Expected: PASS (8 tests)

- [ ] **Step 5: Commit**

```bash
git add src/backend/telephony/twilio/twilio-normalizer.ts tests/unit/twilio-normalizer.test.ts
git commit -m "feat: Twilio status normalizer"
```

---

## Task 2: TwilioAdapter

**Files:**
- Create: `src/backend/telephony/twilio/twilio-adapter.ts`

The adapter registers three Fastify routes on the server instance passed at construction:

1. `GET /telephony/twilio/twiml/:callId` — returns TwiML `<Connect><Stream>` pointing to the WebSocket route
2. `POST /telephony/twilio/status/:callId` — receives Twilio status callbacks (form-urlencoded), fires `onEvent`
3. WebSocket `GET /telephony/twilio/media/:callId` — receives/sends mulaw audio frames, fires `audio_chunk` events

The `answered` event fires from the WebSocket `start` frame — NOT from the `in-progress` status callback — because by the time the WebSocket `start` frame arrives, the socket is already open and MediaRuntime can immediately call `sendAudio`.

- [ ] **Step 1: Create TwilioAdapter**

```typescript
// src/backend/telephony/twilio/twilio-adapter.ts
import twilio from 'twilio';
import type { FastifyInstance } from 'fastify';
import type {
  TelephonyAdapter,
  OutboundCallParams,
  TelephonyCallEvent,
} from '../../telephony-adapter.js';
import { normalizeTwilioStatus } from './twilio-normalizer.js';

export interface TwilioAdapterConfig {
  accountSid: string;
  authToken: string;
  /** Full public URL of the backend, e.g. https://abc123.ngrok.io — no trailing slash */
  publicBaseUrl: string;
}

interface ActiveCall {
  onEvent: (event: TelephonyCallEvent) => void;
  providerCallId: string;
  ws?: import('ws').WebSocket;
}

export class TwilioAdapter implements TelephonyAdapter {
  private client: twilio.Twilio;
  private activeCalls = new Map<string, ActiveCall>();

  constructor(private config: TwilioAdapterConfig) {
    this.client = twilio(config.accountSid, config.authToken);
  }

  /**
   * Register the three Twilio webhook routes on the Fastify instance.
   * Call this once during server startup, before fastify.listen().
   */
  registerRoutes(fastify: FastifyInstance): void {
    // 1. TwiML — returns <Connect><Stream> XML
    fastify.get('/telephony/twilio/twiml/:callId', async (request, reply) => {
      const { callId } = request.params as { callId: string };
      const wsUrl = `${this.config.publicBaseUrl.replace(/^https?/, 'wss')}/telephony/twilio/media/${callId}`;
      const twiml = `<?xml version="1.0" encoding="UTF-8"?><Response><Connect><Stream url="${wsUrl}"/></Connect></Response>`;
      return reply.type('text/xml').send(twiml);
    });

    // 2. Status callback — receives form-urlencoded POST from Twilio
    fastify.post('/telephony/twilio/status/:callId', {
      config: { rawBody: false },
    }, async (request, reply) => {
      const { callId } = request.params as { callId: string };
      const body = request.body as Record<string, string>;
      const status = body['CallStatus'];
      const errorMessage = body['ErrorMessage'];

      const call = this.activeCalls.get(callId);
      if (!call) return reply.status(404).send();

      // Map terminal statuses. 'in-progress' via status callback is NOT where we fire 'answered' —
      // that fires from the WebSocket start frame instead (socket is guaranteed open at that point).
      const event = normalizeTwilioStatus(status, errorMessage);
      if (event && event.type !== 'answered') {
        call.onEvent(event);
      }

      return reply.status(204).send();
    });

    // 3. Media WebSocket — bidirectional mulaw audio
    fastify.get('/telephony/twilio/media/:callId', { websocket: true }, (socket, request) => {
      const { callId } = request.params as { callId: string };
      const call = this.activeCalls.get(callId);
      if (!call) {
        socket.close(4404, 'call not found');
        return;
      }

      call.ws = socket as unknown as import('ws').WebSocket;

      socket.on('message', (raw: Buffer) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(raw.toString());
        } catch {
          return;
        }

        const event = msg['event'] as string;

        if (event === 'start') {
          // WebSocket is open and streaming — fire answered now
          call.onEvent({ type: 'answered' });
        }

        if (event === 'media') {
          const payload = (msg['media'] as Record<string, string>)['payload'];
          const chunk = Buffer.from(payload, 'base64');
          call.onEvent({ type: 'audio_chunk', chunk });
        }

        if (event === 'stop') {
          call.onEvent({ type: 'completed' });
        }
      });

      socket.on('close', () => {
        const activeCall = this.activeCalls.get(callId);
        if (activeCall?.ws === (socket as unknown as import('ws').WebSocket)) {
          activeCall.ws = undefined;
        }
      });
    });
  }

  async createCall(params: OutboundCallParams): Promise<{ providerCallId: string }> {
    const statusCallbackUrl = `${this.config.publicBaseUrl}/telephony/twilio/status/${params.callId}`;
    const twimlUrl = `${this.config.publicBaseUrl}/telephony/twilio/twiml/${params.callId}`;

    const call = await this.client.calls.create({
      to: params.destination,
      from: params.from,
      url: twimlUrl,
      statusCallback: statusCallbackUrl,
      statusCallbackMethod: 'POST',
      statusCallbackEvent: ['initiated', 'ringing', 'answered', 'completed'],
      machineDetection: 'Enable',
      timeout: params.maxDurationSeconds,
    });

    this.activeCalls.set(params.callId, {
      onEvent: params.onEvent,
      providerCallId: call.sid,
    });

    return { providerCallId: call.sid };
  }

  async hangup(providerCallId: string): Promise<void> {
    await this.client.calls(providerCallId).update({ status: 'completed' });
  }

  sendAudio(providerCallId: string, chunk: Buffer): void {
    // Find call by providerCallId
    for (const call of this.activeCalls.values()) {
      if (call.providerCallId === providerCallId && call.ws) {
        const payload = chunk.toString('base64');
        const msg = JSON.stringify({ event: 'media', media: { payload } });
        call.ws.send(msg);
        break;
      }
    }
  }
}
```

- [ ] **Step 2: Verify typecheck**

```bash
npm run typecheck 2>&1 | grep -E "(twilio-adapter|error)" | head -20
```
Expected: no errors from twilio-adapter.ts

- [ ] **Step 3: Commit**

```bash
git add src/backend/telephony/twilio/
git commit -m "feat: TwilioAdapter with TwiML, status callback, and media WebSocket routes"
```

---

## Task 3: ElevenLabs TTS Client

**Files:**
- Create: `src/backend/speech/elevenlabs/elevenlabs-tts.ts`
- Create: `tests/unit/elevenlabs-tts.test.ts`

ElevenLabs TTS: `POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}/stream?output_format=ulaw_8000`
- Header: `xi-api-key`
- Body: `{ text, model_id: "eleven_turbo_v2_5" }`
- Response: binary stream of ulaw_8000 audio (no conversion needed — Twilio accepts this directly)

- [ ] **Step 1: Write failing tests**

```typescript
// tests/unit/elevenlabs-tts.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ElevenLabsTTS } from '../../../src/backend/speech/elevenlabs/elevenlabs-tts.js';

// Minimal fetch mock that returns a ReadableStream of bytes
function makeStreamResponse(chunks: Buffer[]): Response {
  let i = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (i < chunks.length) {
        controller.enqueue(chunks[i++]);
      } else {
        controller.close();
      }
    },
  });
  return new Response(stream, { status: 200 });
}

describe('ElevenLabsTTS', () => {
  let tts: ElevenLabsTTS;
  const fetchMock = vi.fn();

  beforeEach(() => {
    tts = new ElevenLabsTTS({ apiKey: 'test-key' }, fetchMock as typeof fetch);
    fetchMock.mockReset();
  });

  it('calls correct URL with xi-api-key header', async () => {
    fetchMock.mockResolvedValueOnce(makeStreamResponse([Buffer.from([0x01, 0x02])]));

    const chunks: Buffer[] = [];
    for await (const chunk of tts.synthesize('Hello', 'alloy')) {
      chunks.push(chunk);
    }

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/v1/text-to-speech/alloy/stream');
    expect(url).toContain('output_format=ulaw_8000');
    expect((init.headers as Record<string, string>)['xi-api-key']).toBe('test-key');
  });

  it('yields audio chunks from streaming response', async () => {
    const data = [Buffer.from([0x01]), Buffer.from([0x02, 0x03])];
    fetchMock.mockResolvedValueOnce(makeStreamResponse(data));

    const chunks: Buffer[] = [];
    for await (const chunk of tts.synthesize('Hello', 'alloy')) {
      chunks.push(chunk);
    }

    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toEqual(Buffer.from([0x01]));
    expect(chunks[1]).toEqual(Buffer.from([0x02, 0x03]));
  });

  it('throws on non-200 response', async () => {
    fetchMock.mockResolvedValueOnce(new Response('Unauthorized', { status: 401 }));

    await expect(async () => {
      for await (const _ of tts.synthesize('Hello', 'alloy')) { /* drain */ }
    }).rejects.toThrow('ElevenLabs TTS error: 401');
  });

  it('includes model_id in request body', async () => {
    fetchMock.mockResolvedValueOnce(makeStreamResponse([Buffer.from([0x00])]));

    for await (const _ of tts.synthesize('Test', 'voice123')) { /* drain */ }

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body.model_id).toBe('eleven_turbo_v2_5');
    expect(body.text).toBe('Test');
  });
});
```

- [ ] **Step 2: Run — expect FAIL**

```bash
npm test tests/unit/elevenlabs-tts.test.ts
```
Expected: FAIL — "Cannot find module"

- [ ] **Step 3: Implement**

```typescript
// src/backend/speech/elevenlabs/elevenlabs-tts.ts
const ELEVENLABS_BASE = 'https://api.elevenlabs.io';
const MODEL_ID = 'eleven_turbo_v2_5';

export interface ElevenLabsTTSConfig {
  apiKey: string;
}

export class ElevenLabsTTS {
  constructor(
    private config: ElevenLabsTTSConfig,
    private fetchFn: typeof fetch = fetch,
  ) {}

  async *synthesize(text: string, voiceId: string): AsyncGenerator<Buffer> {
    const url = `${ELEVENLABS_BASE}/v1/text-to-speech/${encodeURIComponent(voiceId)}/stream?output_format=ulaw_8000`;

    const response = await this.fetchFn(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'xi-api-key': this.config.apiKey,
      },
      body: JSON.stringify({ text, model_id: MODEL_ID }),
    });

    if (!response.ok) {
      throw new Error(`ElevenLabs TTS error: ${response.status}`);
    }

    if (!response.body) {
      throw new Error('ElevenLabs TTS: no response body');
    }

    const reader = response.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        yield Buffer.from(value);
      }
    } finally {
      reader.releaseLock();
    }
  }
}
```

- [ ] **Step 4: Run — expect PASS**

```bash
npm test tests/unit/elevenlabs-tts.test.ts
```
Expected: PASS (4 tests)

- [ ] **Step 5: Commit**

```bash
git add src/backend/speech/elevenlabs/elevenlabs-tts.ts tests/unit/elevenlabs-tts.test.ts
git commit -m "feat: ElevenLabs TTS client with ulaw_8000 streaming"
```

---

## Task 4: ElevenLabs STT Client

**Files:**
- Create: `src/backend/speech/elevenlabs/elevenlabs-stt.ts`
- Create: `tests/unit/elevenlabs-stt.test.ts`

ElevenLabs STT WebSocket:
- URL: `wss://api.elevenlabs.io/v1/speech-to-text/realtime?audio_format=ulaw_8000&commit_strategy=vad&model_id=scribe_v1`
- Header: `xi-api-key`
- Send: `{ message_type: "input_audio_chunk", audio_base_64: "<base64>" }`
- Receive: `{ type: "partial_transcript", text: "..." }` → final: false
- Receive: `{ type: "committed_transcript", text: "..." }` → final: true

- [ ] **Step 1: Write failing tests**

```typescript
// tests/unit/elevenlabs-stt.test.ts
import { describe, it, expect, vi } from 'vitest';
import { ElevenLabsSTT } from '../../../src/backend/speech/elevenlabs/elevenlabs-stt.js';
import { EventEmitter } from 'node:events';

// Minimal ws.WebSocket mock
function makeWsMock() {
  const emitter = new EventEmitter();
  const ws = {
    send: vi.fn(),
    close: vi.fn(),
    on: emitter.on.bind(emitter),
    once: emitter.once.bind(emitter),
    emit: emitter.emit.bind(emitter),
    readyState: 1, // OPEN
    OPEN: 1,
  };
  return ws;
}

describe('ElevenLabsSTT', () => {
  it('connects to correct URL with xi-api-key header', () => {
    const wsMock = makeWsMock();
    const WsConstructor = vi.fn(() => wsMock);

    const stt = new ElevenLabsSTT(
      { apiKey: 'test-key' },
      WsConstructor as unknown as typeof import('ws').WebSocket,
    );
    stt.startTranscription('call_123', () => {});

    expect(WsConstructor).toHaveBeenCalledWith(
      expect.stringContaining('/v1/speech-to-text/realtime'),
      expect.objectContaining({ headers: { 'xi-api-key': 'test-key' } }),
    );
    const url = WsConstructor.mock.calls[0][0] as string;
    expect(url).toContain('audio_format=ulaw_8000');
    expect(url).toContain('commit_strategy=vad');
  });

  it('sends audio as base64 input_audio_chunk', () => {
    const wsMock = makeWsMock();
    const WsConstructor = vi.fn(() => wsMock);
    const stt = new ElevenLabsSTT({ apiKey: 'k' }, WsConstructor as unknown as typeof import('ws').WebSocket);

    const session = stt.startTranscription('call_1', () => {});
    wsMock.emit('open');

    const chunk = Buffer.from([0x01, 0x02, 0x03]);
    session.sendAudio(chunk);

    expect(wsMock.send).toHaveBeenCalledWith(
      JSON.stringify({ message_type: 'input_audio_chunk', audio_base_64: chunk.toString('base64') }),
    );
  });

  it('queues audio before open and flushes on open', () => {
    const wsMock = makeWsMock();
    const WsConstructor = vi.fn(() => wsMock);
    const stt = new ElevenLabsSTT({ apiKey: 'k' }, WsConstructor as unknown as typeof import('ws').WebSocket);

    const session = stt.startTranscription('call_1', () => {});
    const chunk = Buffer.from([0xAA]);
    session.sendAudio(chunk); // sent before 'open' — should queue

    expect(wsMock.send).not.toHaveBeenCalled();
    wsMock.emit('open');
    expect(wsMock.send).toHaveBeenCalledTimes(1);
  });

  it('fires onSegment with final=false for partial_transcript', () => {
    const wsMock = makeWsMock();
    const WsConstructor = vi.fn(() => wsMock);
    const stt = new ElevenLabsSTT({ apiKey: 'k' }, WsConstructor as unknown as typeof import('ws').WebSocket);

    const onSegment = vi.fn();
    stt.startTranscription('call_1', onSegment);
    wsMock.emit('open');
    wsMock.emit('message', JSON.stringify({ type: 'partial_transcript', text: 'Hel' }));

    expect(onSegment).toHaveBeenCalledWith(expect.objectContaining({ text: 'Hel', final: false }));
  });

  it('fires onSegment with final=true for committed_transcript', () => {
    const wsMock = makeWsMock();
    const WsConstructor = vi.fn(() => wsMock);
    const stt = new ElevenLabsSTT({ apiKey: 'k' }, WsConstructor as unknown as typeof import('ws').WebSocket);

    const onSegment = vi.fn();
    stt.startTranscription('call_1', onSegment);
    wsMock.emit('open');
    wsMock.emit('message', JSON.stringify({ type: 'committed_transcript', text: 'Hello there.' }));

    expect(onSegment).toHaveBeenCalledWith(expect.objectContaining({ text: 'Hello there.', final: true }));
  });

  it('close() closes the WebSocket', () => {
    const wsMock = makeWsMock();
    const WsConstructor = vi.fn(() => wsMock);
    const stt = new ElevenLabsSTT({ apiKey: 'k' }, WsConstructor as unknown as typeof import('ws').WebSocket);

    const session = stt.startTranscription('call_1', () => {});
    session.close();
    expect(wsMock.close).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run — expect FAIL**

```bash
npm test tests/unit/elevenlabs-stt.test.ts
```
Expected: FAIL — "Cannot find module"

- [ ] **Step 3: Implement**

```typescript
// src/backend/speech/elevenlabs/elevenlabs-stt.ts
import WebSocket from 'ws';
import type { TranscriptSegmentData, TranscriptionSession } from '../../speech-adapter.js';

const ELEVENLABS_STT_URL =
  'wss://api.elevenlabs.io/v1/speech-to-text/realtime?audio_format=ulaw_8000&commit_strategy=vad&model_id=scribe_v1';

export interface ElevenLabsSTTConfig {
  apiKey: string;
}

export class ElevenLabsSTT {
  constructor(
    private config: ElevenLabsSTTConfig,
    private WsClass: typeof WebSocket = WebSocket,
  ) {}

  startTranscription(
    _callId: string,
    onSegment: (segment: TranscriptSegmentData) => void,
  ): TranscriptionSession {
    const ws = new this.WsClass(ELEVENLABS_STT_URL, {
      headers: { 'xi-api-key': this.config.apiKey },
    });

    const queue: Buffer[] = [];
    let isOpen = false;

    ws.on('open', () => {
      isOpen = true;
      for (const chunk of queue) {
        ws.send(JSON.stringify({
          message_type: 'input_audio_chunk',
          audio_base_64: chunk.toString('base64'),
        }));
      }
      queue.length = 0;
    });

    ws.on('message', (raw: Buffer) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      const type = msg['type'] as string;
      const text = msg['text'] as string;

      if (type === 'partial_transcript') {
        onSegment({ text, final: false, timestamp: new Date().toISOString() });
      } else if (type === 'committed_transcript') {
        onSegment({ text, final: true, timestamp: new Date().toISOString() });
      }
    });

    ws.on('error', () => { /* log silently; connection issues are non-fatal */ });

    return {
      sendAudio(chunk: Buffer): void {
        if (isOpen) {
          ws.send(JSON.stringify({
            message_type: 'input_audio_chunk',
            audio_base_64: chunk.toString('base64'),
          }));
        } else {
          queue.push(chunk);
        }
      },
      close(): void {
        ws.close();
      },
    };
  }
}
```

- [ ] **Step 4: Run — expect PASS**

```bash
npm test tests/unit/elevenlabs-stt.test.ts
```
Expected: PASS (6 tests)

- [ ] **Step 5: Commit**

```bash
git add src/backend/speech/elevenlabs/elevenlabs-stt.ts tests/unit/elevenlabs-stt.test.ts
git commit -m "feat: ElevenLabs STT client with VAD commit strategy"
```

---

## Task 5: ElevenLabsSpeechAdapter

**Files:**
- Create: `src/backend/speech/elevenlabs/elevenlabs-speech-adapter.ts`

Composes `ElevenLabsTTS` and `ElevenLabsSTT` into the `SpeechAdapter` interface.

- [ ] **Step 1: Create elevenlabs-speech-adapter.ts**

```typescript
// src/backend/speech/elevenlabs/elevenlabs-speech-adapter.ts
import type { SpeechAdapter, TranscriptSegmentData, TranscriptionSession } from '../../speech-adapter.js';
import { ElevenLabsTTS } from './elevenlabs-tts.js';
import { ElevenLabsSTT } from './elevenlabs-stt.js';

export interface ElevenLabsSpeechAdapterConfig {
  apiKey: string;
}

export class ElevenLabsSpeechAdapter implements SpeechAdapter {
  private tts: ElevenLabsTTS;
  private stt: ElevenLabsSTT;

  constructor(config: ElevenLabsSpeechAdapterConfig) {
    this.tts = new ElevenLabsTTS({ apiKey: config.apiKey });
    this.stt = new ElevenLabsSTT({ apiKey: config.apiKey });
  }

  startTranscription(
    callId: string,
    onSegment: (segment: TranscriptSegmentData) => void,
  ): TranscriptionSession {
    return this.stt.startTranscription(callId, onSegment);
  }

  synthesize(text: string, voiceId: string): AsyncGenerator<Buffer> {
    return this.tts.synthesize(text, voiceId);
  }
}
```

- [ ] **Step 2: Verify typecheck**

```bash
npm run typecheck 2>&1 | grep -E "(elevenlabs|error)" | head -20
```
Expected: no errors

- [ ] **Step 3: Commit**

```bash
git add src/backend/speech/elevenlabs/elevenlabs-speech-adapter.ts
git commit -m "feat: ElevenLabsSpeechAdapter composing TTS + STT"
```

---

## Task 6: Wire Real Providers in Backend Index

**Files:**
- Modify: `src/backend/index.ts`

When `USE_MOCKS=false`:
- Instantiate `TwilioAdapter` with env vars `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `PHONE_FRIEND_PUBLIC_BASE_URL`
- Instantiate `ElevenLabsSpeechAdapter` with `ELEVENLABS_API_KEY`
- Call `telephony.registerRoutes(fastify)` before `fastify.listen()`
- Validate required env vars and throw descriptive errors if missing

Required env vars for real providers:
```
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
TWILIO_FROM_NUMBER=
ELEVENLABS_API_KEY=
PHONE_FRIEND_PUBLIC_BASE_URL=   # e.g. https://abc.ngrok.io
```

- [ ] **Step 1: Read current index.ts**

Read `src/backend/index.ts` to understand current structure before editing.

- [ ] **Step 2: Update index.ts**

```typescript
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

function requireEnv(name: string): string {
  const val = process.env[name];
  if (!val) throw new Error(`Missing required environment variable: ${name}`);
  return val;
}

async function start() {
  const fastify = Fastify({ logger: { level: process.env.PHONE_FRIEND_LOG_LEVEL ?? 'info' } });

  const sessions = new SessionRegistry();
  const publishers = new PublisherRegistry();

  const policy = new PolicyEngine({
    allowlistMode: process.env.PHONE_FRIEND_ALLOWLIST_MODE === 'true',
    recordingAllowed: process.env.PHONE_FRIEND_RECORDING_ALLOWED !== 'false',
  });

  let telephony: TelephonyAdapter;
  let speech: SpeechAdapter;

  if (USE_MOCKS) {
    // Dynamic imports for mocks (located outside src/ root — paths computed to avoid rootDir TS error)
    const mocksBase = new URL('../../mocks', import.meta.url).pathname;
    const { MockTelephonyAdapter } = await import(`${mocksBase}/telephony/mock-telephony-adapter.js`) as
      { MockTelephonyAdapter: new () => TelephonyAdapter };
    const { MockSpeechAdapter } = await import(`${mocksBase}/speech/mock-speech-adapter.js`) as
      { MockSpeechAdapter: new () => SpeechAdapter };

    telephony = new MockTelephonyAdapter();
    speech = new MockSpeechAdapter();
  } else {
    // Real providers
    const accountSid = requireEnv('TWILIO_ACCOUNT_SID');
    const authToken = requireEnv('TWILIO_AUTH_TOKEN');
    const publicBaseUrl = requireEnv('PHONE_FRIEND_PUBLIC_BASE_URL');
    const elevenLabsApiKey = requireEnv('ELEVENLABS_API_KEY');

    const { TwilioAdapter } = await import('./telephony/twilio/twilio-adapter.js');
    const { ElevenLabsSpeechAdapter } = await import('./speech/elevenlabs/elevenlabs-speech-adapter.js');

    // @fastify/websocket required for Twilio media stream
    const fastifyWebsocket = (await import('@fastify/websocket')).default;
    await fastify.register(fastifyWebsocket);

    const twilio = new TwilioAdapter({ accountSid, authToken, publicBaseUrl });
    twilio.registerRoutes(fastify);
    telephony = twilio;
    speech = new ElevenLabsSpeechAdapter({ apiKey: elevenLabsApiKey });
  }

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
```

- [ ] **Step 3: Typecheck**

```bash
npm run typecheck
```
Expected: no errors

- [ ] **Step 4: Run full test suite**

```bash
npm test
```
Expected: all existing tests still pass (new real-provider code is not covered by unit tests — integration requires live credentials)

- [ ] **Step 5: Smoke test mock mode still works**

```bash
USE_MOCKS=true PHONE_FRIEND_API_KEY=dev ANTHROPIC_API_KEY=dummy npm run dev:backend &
sleep 2
curl -s http://localhost:3000/v1/calls -X POST \
  -H 'Content-Type: application/json' \
  -d '{"destination":"+14165551234","from":"+14165550000","voice":"alloy","objective":"Test","disclosure":false,"transcript":true,"recording":false,"max_duration_seconds":1800,"greeting_timeout_seconds":2,"post_turn_silence_seconds":5,"caption_mode":"final"}' \
  | jq .
kill %1 2>/dev/null
```
Expected: `{"call_id":"call_...","state":"VALIDATING",...}`

- [ ] **Step 6: Commit**

```bash
git add src/backend/index.ts
git commit -m "feat: wire real Twilio + ElevenLabs providers when USE_MOCKS=false"
```

---

## Task 7: Final Verification

- [ ] **Step 1: Run complete test suite**

```bash
npm test
```
Expected: all tests pass (unit + integration + e2e)

- [ ] **Step 2: Typecheck**

```bash
npm run typecheck
```
Expected: no errors

- [ ] **Step 3: Smoke test with real credentials (manual)**

Set env vars in `.env`:
```
USE_MOCKS=false
TWILIO_ACCOUNT_SID=<your sid>
TWILIO_AUTH_TOKEN=<your token>
TWILIO_FROM_NUMBER=<your twilio number>
ELEVENLABS_API_KEY=<your key>
PHONE_FRIEND_PUBLIC_BASE_URL=<your ngrok url>
ANTHROPIC_API_KEY=<your key>
```

Start ngrok: `ngrok http 3000`
Start backend: `npm run dev:backend`
Place call: `npm run dev:cli -- call +1YOURNUMBER --from +1TWILIONUMBER --objective "Say hello and ask how they are"`

Expected: real phone rings, ElevenLabs speaks, transcription appears in terminal

- [ ] **Step 4: Final commit**

```bash
git add -A
git commit -m "chore: Phase B complete — real Twilio + ElevenLabs providers"
```
