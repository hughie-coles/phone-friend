# Phone Friend — Implementation Design

**Date:** 2026-04-14
**Status:** Approved
**PRD:** `PRD.md` (source of truth for all behavioural requirements)

---

## Context

Phone Friend is a CLI tool that places an outbound phone call and has an AI agent autonomously conduct the conversation with the callee over voice. The operator initiates from the terminal, observes the live transcript, and can hang up. The AI agent owns the conversation.

This design document records the implementation decisions made during design review. The PRD defines all behavioural requirements; this document records tech stack, architecture choices, module structure, and development strategy.

---

## Tech Stack

| Concern | Choice | Rationale |
|---|---|---|
| Language | TypeScript (strict) | PRD requirement |
| Backend framework | Fastify | TypeScript-first, SSE + WebSocket plugins, fast |
| CLI argument parsing | Commander.js | Standard, minimal |
| SSE client (CLI) | `eventsource` npm package | Lightweight SSE consumer |
| Telephony | Twilio Node.js SDK | PRD requirement |
| Speech (STT + TTS) | ElevenLabs API | PRD requirement |
| Conversation runtime | Anthropic SDK (claude-sonnet-4-6 default) | Behind `ConversationRuntime` interface; swappable |
| Audio conversion | `mulaw` npm package | mulaw↔PCM for Twilio↔ElevenLabs |
| Test framework | Vitest | Fast, TypeScript-native |
| Linter | ESLint + Prettier | Standard |

---

## Project Structure

Single TypeScript package. No workspaces. Matches PRD's recommended layout exactly.

```
phone-friend/
  src/
    cli/
      commands/
        call.ts          # Commander.js command handler
      ui/
        renderer.ts      # Terminal state + transcript rendering
      artifacts/
        writer.ts        # metadata.json, transcript.md, transcript.jsonl
    backend/
      api/
        routes/
          calls.ts       # POST /v1/calls
          events.ts      # GET /v1/calls/:id/events (SSE)
          control.ts     # POST /v1/calls/:id/control
        validation/
          call-request.ts
      calls/
        call-session.ts  # Session record, state
        state-machine.ts # Call state transitions
      runtime/
        conversation-runtime.ts   # ConversationRuntime interface
        anthropic-runtime.ts      # Claude implementation (default)
        prompt-builder.ts         # Structured 6-section prompt assembly
        turn-manager.ts           # Turn-taking state machine
      telephony/
        telephony-adapter.ts      # TelephonyAdapter interface
        twilio/
          twilio-adapter.ts
          twilio-normalizer.ts    # Raw Twilio events → internal events
      speech/
        speech-adapter.ts         # SpeechAdapter interface
        elevenlabs/
          elevenlabs-stt.ts
          elevenlabs-tts.ts
      media/
        media-runtime.ts          # Coordinate audio, interruption, silence timer
      events/
        event-types.ts            # All SSE event payload types
        event-publisher.ts        # Broadcast to SSE subscribers
      policy/
        policy-engine.ts          # Allowlist, recording policy checks
    shared/
      schema/
        events.ts                 # Shared event types (CLI + backend)
      validation/
        phone-number.ts           # E.164 +1 validation
        call-options.ts
      constants/
        defaults.ts               # Default timeouts, templates
        templates.ts              # Fixed response templates (silence reprompt, closings)
  mocks/
    telephony/
      mock-telephony-adapter.ts
    speech/
      mock-speech-adapter.ts
    runtime/
      mock-conversation-runtime.ts
  tests/
    unit/
    integration/
    e2e/
```

---

## Module Boundaries

Enforced by convention (PRD RD-7, module boundary rules section):

- `telephony/twilio/*` — may use Twilio SDK
- `speech/elevenlabs/*` — may use ElevenLabs SDK/HTTP
- `runtime/*` — must NOT import Twilio or ElevenLabs directly
- `cli/*` — must NOT import Twilio, ElevenLabs, or Anthropic directly
- `shared/*` — provider-agnostic only

---

## Key Interfaces

### ConversationRuntime
```ts
interface ConversationContext {
  callId: string;
  objective: string;
  prompt?: string;
  history: TranscriptEntry[];
  turnTrigger: 'callee_utterance' | 'greeting_timeout' | 'repair_followup';
}

interface TurnResult {
  text: string;
  shouldEndCall: boolean;
  endReason?: string;
}

interface ConversationRuntime {
  generateResponse(ctx: ConversationContext): Promise<TurnResult>;
}
```

Default implementation: `AnthropicRuntime` using `claude-sonnet-4-6`. Swappable for any other provider (OpenAI, Gemini, local) by implementing the interface.

### TelephonyAdapter
```ts
interface TelephonyAdapter {
  createCall(params: OutboundCallParams): Promise<{ providerCallId: string }>;
  hangup(providerCallId: string): Promise<void>;
  onMediaStream(callId: string, handler: MediaStreamHandler): void;
  sendAudio(callId: string, mulawChunks: Buffer): Promise<void>;
}
```

### SpeechAdapter
```ts
interface SpeechAdapter {
  startTranscription(callId: string, onSegment: TranscriptSegmentHandler): TranscriptionSession;
  synthesize(text: string, voiceId: string): AsyncIterable<Buffer>; // mulaw 8kHz chunks
}
```

---

## Call Flow

```
CLI: phone-friend call +1xxx --from +1yyy --objective "..."
  │
  ├─ Preflight validation (number format, objective, env vars)
  ├─ Create artifact directory
  ├─ POST /v1/calls → { call_id, events_url }
  ├─ Open SSE stream on events_url
  └─ Render events until call.ended

Backend: POST /v1/calls
  ├─ Validate request
  ├─ Enforce policy (allowlist, recording)
  ├─ Create CallSession (state: VALIDATING)
  ├─ Start TelephonyAdapter.createCall() → providerCallId
  ├─ Emit call.state_changed(DIALING)
  └─ Return { call_id, events_url, control_url }

Twilio callbacks → backend:
  ├─ ringing    → emit call.state_changed(RINGING)
  ├─ answered   → emit call.state_changed(ANSWERED)
  │              → start MediaRuntime
  │              → if disclosure: play disclosure TTS, then ACTIVE
  │              → else: ACTIVE, start GREETING_WAIT
  └─ terminal   → emit call.ended

ACTIVE loop (MediaRuntime):
  Twilio WS → mulaw audio → ElevenLabs STT WS
    ├─ transcript.segment  → emit (if caption_mode=partial)
    └─ transcript.finalized → TurnManager
         ├─ if GREETING_WAIT active + speech started in window: wait for finalized, then generate
         ├─ if GREETING_WAIT expired without greeting: generate (trigger: greeting_timeout)
         └─ else: generate (trigger: callee_utterance)

TurnManager:
  IDLE → GENERATING → AnthropicRuntime.generateResponse()
       → SPEAKING   → ElevenLabs TTS → mulaw → Twilio WS
       → IDLE (completed) or INTERRUPTED (callee barge-in)

Interruption:
  - any callee audio during SPEAKING → discard TTS stream → INTERRUPTED → GENERATING
```

---

## Prompt Assembly

Six sections in fixed order (PRD §Prompt Contract):

1. `SYSTEM RULES` — fixed, not user-overridable
2. `ROLE / PERSONA` — default prompt or `--prompt-file` contents
3. `OBJECTIVE` — `--objective` text
4. `HARD CONSTRAINTS` — fixed non-negotiables
5. `CONVERSATION HISTORY` — full transcript for this call
6. `TURN INSTRUCTION` — callee utterance response or greeting timeout initiation

Model response must be structured JSON for MVP:
```json
{ "text": "...", "shouldEndCall": false }
```
`AnthropicRuntime` uses the Anthropic messages API with a tool definition that forces structured output (tool use guarantees JSON schema compliance; plain "respond in JSON" instructions do not).

---

## Fixed Templates

Defined in `shared/constants/templates.ts` (not generated by model):

- Silence reprompt: `"Hello? Are you still there?"`
- Closing (objective complete): `"Thanks for your time. Goodbye."`
- Closing (declined): `"Understood. Thanks for your time. Goodbye."`
- Closing (asked to end): `"Of course. Goodbye."`
- Closing (do not contact): `"Understood. We will not continue this call. Goodbye."`
- Closing (unproductive): `"I don't think I can help further on this call. Goodbye."`

---

## SSE Event System

Backend maintains an `EventPublisher` per call session. SSE connections subscribe to their call's publisher. On call end, publisher flushes and closes.

Events follow exact schemas from PRD §Exact Event Payload Schemas.

---

## Artifacts

Written by the CLI from SSE events and the final `call.ended` payload:
- `metadata.json` — written on call end (all required + optional fields from PRD)
- `transcript.md` — finalized lines only, written incrementally
- `transcript.jsonl` — all events + partials, written incrementally

Directory created before `POST /v1/calls`. If directory already exists for a call_id, preflight fails.

---

## Development Phases

### Phase 1 — Mocks (local loop)
All providers mocked. Full CLI → backend → SSE → artifact flow works locally. All unit and integration tests pass. CLI renders correctly.

### Phase 2 — Real Twilio
Replace `MockTelephonyAdapter` with `TwilioAdapter`. Requires ngrok or Cloudflare tunnel for Twilio webhooks during development. Test real dial/ring/answer/hangup.

### Phase 3 — Real ElevenLabs
Replace `MockSpeechAdapter` with ElevenLabs STT + TTS. Test audio streaming, mulaw conversion, real transcription, real synthesis.

### Phase 4 — Full E2E
Live call: Claude conducts a real conversation. Acceptance criteria from PRD §Acceptance Criteria must all pass.

---

## Environment Variables

See PRD §Environment Variables for full list. Required for Phase 2+:
- `PHONE_FRIEND_API_KEY` — backend auth key
- `PHONE_FRIEND_BASE_URL` — CLI connects here
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`
- `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`
- `ANTHROPIC_API_KEY`

---

## Testing Strategy

Follows PRD §Testing Requirements:
- **Unit**: validation, state machine, prompt builder, templates, artifact paths
- **Integration**: session creation, SSE consumption, control dispatch, artifact writing, turn behavior, prompt construction
- **E2E**: full call scenarios with mocked telephony + mocked runtime (see PRD §End-to-End Tests for full list)

---

## Exit Codes

Per PRD RD-10:
- `0` — COMPLETED
- `1` — preflight failure
- `2` — backend session creation failure
- `3` — runtime failure after session creation
- `130` — Ctrl-C
