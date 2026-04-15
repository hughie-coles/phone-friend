# Product Requirements Document

## Product
Phone Friend

## Status
Implementation PRD

## Purpose of This Document
This PRD defines an MVP that a coding agent can implement without product guesswork. It describes a CLI-started outbound phone calling system where an AI agent conducts the live conversation with the recipient after the call is answered.

## Document Rules
- This document defines the source of truth for MVP behavior.
- If the implementation needs to choose between multiple approaches, it must choose the simplest approach consistent with this document.
- MVP optimizes for a reliable single-call vertical slice, not platform completeness.
- "Must" means required for MVP acceptance.
- "Should" means desirable but not required for MVP acceptance.

## Product Summary
Phone Friend is a CLI-first application that places an outbound phone call to a recipient and lets an AI agent conduct the conversation with the recipient over voice.

The operator uses a terminal command to start the call and provide the destination number and conversation instructions. Once the recipient answers, the AI agent speaks to the recipient, listens to the recipient's responses, decides what to say next, and continues the conversation until it reaches a natural completion or a termination condition.

The operator does not speak live during the call in MVP. The CLI is used to initiate the call, observe the call state, view the live transcript, and optionally terminate the call.

## One-Sentence Definition
`phone-friend` lets a user start an outbound phone call from the CLI and have an AI agent autonomously conduct the conversation with the callee by voice.

## Product Decision Summary
- The call is initiated from a local CLI.
- The user provides a destination phone number in E.164 format.
- The AI agent owns the conversation after the call is answered.
- The human operator does not provide live microphone input in MVP.
- The callee hears only synthesized AI voice.
- The system listens to the callee's speech, transcribes it, sends it to the AI runtime, generates the next response, and speaks it back to the callee.
- The CLI shows call state, live transcript, and call summary.
- The CLI may hang up the call, but does not participate in the conversation audio path.
- Disclosure is optional in MVP and is off by default.
- MVP supports one active outbound call per CLI process.
- MVP is outbound-only and North America only: `+1` numbers.
- MVP stores metadata and transcript by default. Recording is off by default.
- MVP uses backend-hosted orchestration. The CLI does not talk directly to telephony or model providers.
- MVP uses local filesystem artifacts written by the CLI.
- Allowlist mode is supported but off by default.
- Telephony provider for MVP: Twilio.
- Speech provider for MVP: ElevenLabs for both speech-to-text and text-to-speech.
- Model/runtime orchestration remains backend-controlled and provider-agnostic at the application boundary.

## Problem Statement
There is no simple CLI-native way to trigger an outbound phone call and let an AI agent autonomously carry the conversation over voice. Existing approaches require stitching together telephony, speech recognition, language models, speech synthesis, state management, and safety controls. The product should reduce this to one command and one observable execution loop.

## Goals
- Provide a single CLI command to place an outbound AI phone call.
- Let the AI agent autonomously hold a real-time conversation with the callee.
- Show explicit call state and live transcript in the terminal.
- Persist transcript and metadata for review and debugging.
- Enforce clear safety defaults and call controls.

## Non-Goals
- Human-in-the-loop live speaking from the CLI.
- Inbound calling.
- Parallel dialing or campaigns.
- Call center workflows.
- Multi-party conferencing.
- International dialing beyond `+1`.
- CRM integrations.
- Multi-tenant auth, billing, or admin UI.

## Primary User
A developer or technical operator who wants to initiate and monitor an autonomous AI phone call from the command line.

## Core User Story
As an operator, I run a terminal command with a destination phone number and a prompt, and the AI agent places the call, speaks with the recipient, and continues the conversation autonomously while I observe the transcript and optionally stop the call.

Minimum usable call intent for MVP:
- destination phone number
- effective objective

## Explicit Product Behavior

### Conversation Model
- The CLI starts the call and then enters an observation/control loop.
- The telephony provider connects the callee audio to the backend media runtime.
- The backend transcribes the callee's speech.
- The backend sends the transcript and conversation state to the AI runtime.
- The AI runtime decides the next assistant message.
- The backend synthesizes that message into speech.
- The synthesized speech is played to the callee.
- This loop continues until the AI decides to end the conversation, the callee hangs up, the operator hangs up from the CLI, or a failure occurs.

Conversation loop:
- callee speech -> STT -> AI runtime -> text response -> TTS -> callee

### Agent Behavior Model
- The AI agent is the active speaker in the conversation.
- The AI agent may ask questions, answer questions, follow a provided goal, and decide when the conversation is complete.
- The AI agent must follow the provided system prompt and call objective.
- The AI agent may use conversation history from the current call only.
- The AI agent must not access external tools in MVP unless explicitly added in a later version.
- The AI agent must not place other calls, send messages, or trigger external workflows in MVP.
- The AI agent is a bounded conversational agent, not an open-ended autonomous actor.
- The AI agent may ask follow-up questions only when they are directly relevant to the stated objective.
- The AI agent may answer recipient questions only when the answer is directly supported by the prompt, objective, or conversation transcript.
- The AI agent must not invent facts, capabilities, policies, pricing, scheduling commitments, or external actions not explicitly provided in prompt or transcript.
- The AI agent must not change or broaden the objective during the call.
- The AI agent must not promise a follow-up action unless that action is explicitly represented as in-scope in the prompt.
- If the conversation moves outside the allowed scope, the AI agent must redirect briefly or end politely.

### Disclosure Model
- Default behavior: disclosure off.
- If disclosure is enabled, immediately after answer and before any goal-directed conversation begins, the system speaks:
  `Hello. This is an AI voice calling system.`
- After disclosure finishes, the agent begins the conversation.
- Disclosure is fixed text in MVP and not configurable.
- Disclosure uses the configured AI voice.
- If disclosure is disabled, the system proceeds directly to conversation start handling.

### Conversation Start Model
- After answer, the system must enter a `GREETING_WAIT` phase.
- Greeting window default: `2.0` seconds from `ANSWERED` or from disclosure completion if disclosure is enabled.
- Only finalized callee transcript generated from speech that begins during the greeting window counts as a valid first greeting.
- Raw audio activity, noise, or partial transcript alone must not count as a valid greeting.
- If a valid first greeting is produced, the AI must respond after that transcript finalizes.
- If no valid first greeting is produced before the greeting window expires, the AI must generate and speak the first utterance.
- The first AI utterance is generated from the system prompt, objective, and any transcript accumulated so far.

### Completion Model
A call is complete when one of the following happens:
- the AI decides the conversation goal is complete and hangs up,
- the callee hangs up,
- the operator hangs up from the CLI,
- the maximum call duration is reached,
- a terminal provider, media, or policy failure occurs.
- the callee clearly declines, asks to end the call, or asks not to be contacted, and the AI ends the call politely.
- the conversation becomes irrecoverably unproductive and the AI ends the call politely.

## Explicitly Resolved Decisions

### RD-1 Control Ownership
The AI agent owns the conversation content. The human operator only starts, monitors, and optionally terminates the call.

### RD-2 Success Definition
A call is considered successful only if it reaches `ACTIVE` and the AI agent delivers at least one conversational utterance.

### RD-3 First Turn
The first meaningful turn is conditional:
- if a finalized callee greeting is produced from speech begun during `GREETING_WAIT`, the AI responds,
- otherwise the AI initiates when `GREETING_WAIT` expires.

### RD-4 Transcript Authority
Transcript artifacts are operational records and are not guaranteed to be legally authoritative.

### RD-5 Persistence Location
Artifacts are written locally under `PHONE_FRIEND_ARTIFACT_ROOT` if set, otherwise under `./calls` relative to the CLI working directory.

### RD-6 Event Streaming Transport
Call state and transcript events must use server-sent events in MVP. Media transport between telephony/media runtime components may use websocket or provider-native streaming internally.

### RD-7 Backend Topology
The implementation should treat the backend as one TypeScript service for MVP, even if internally separated into modules.

### RD-8 Call Parallelism
One CLI process manages one active call.

### RD-9 Artifact Ownership
The CLI writes local artifacts from backend events and final summary data.

### RD-10 Exit Codes
- `0`: call reached terminal state `COMPLETED`
- `1`: preflight validation or configuration failure
- `2`: backend session creation failure
- `3`: runtime failure after session creation
- `130`: local interrupt such as `Ctrl-C`

### RD-11 Agent Autonomy Boundary
The AI agent is allowed to converse adaptively within the stated objective, but only inside a bounded scope:
- it may clarify,
- it may ask directly relevant follow-up questions,
- it may answer directly relevant questions,
- it may adapt wording and order of questions,
- it may decide the call should end.

It is not allowed to:
- broaden the task,
- improvise unsupported facts,
- claim capabilities it does not have,
- commit to off-call actions not provided in the prompt,
- use external tools or services in MVP.

### RD-12 Call Completion Boundary
The AI agent may autonomously end the call only under these conditions:
- the stated objective is achieved,
- the recipient clearly declines,
- the recipient asks to end the call,
- the recipient asks not to be contacted,
- the conversation becomes irrecoverably unproductive after limited repair attempts.

The AI agent must not continue indefinitely once one of those conditions is met.

### RD-13 Policy Defaults
MVP policy defaults are:
- allowlist mode off by default,
- transcript on by default,
- recording off by default,
- disclosure off by default,
- `+1` destination numbers only.

If the recipient asks not to be contacted, the AI must end the call politely and immediately.

### RD-14 Provider Choices
The MVP provider stack is fixed as:
- Twilio for outbound telephony and call lifecycle events
- ElevenLabs for speech-to-text
- ElevenLabs for text-to-speech

The coding agent should implement provider adapters behind internal interfaces, but should not build alternate provider support in MVP.

## CLI Specification

### Command Name

```bash
phone-friend
```

### Primary Command

```bash
phone-friend call <destination>
```

`<destination>` must be valid E.164 and begin with `+1`.
An effective objective must also be available for every call.

### Supported Flags for MVP

```bash
phone-friend call <destination> \
  --from <source-number> \
  --voice <voice-id> \
  --prompt-file <path> \
  --objective <text> \
  --disclosure <on|off> \
  --transcript <on|off> \
  --recording <on|off> \
  --max-duration-seconds <int> \
  --greeting-timeout-seconds <int> \
  --post-turn-silence-seconds <int> \
  --caption-mode <off|final|partial> \
  --backend-timeout-seconds <int>
```

### Flag Semantics
- `--from`
  Required unless `PHONE_FRIEND_DEFAULT_FROM_NUMBER` is set.
  Must be a valid E.164 `+1` number owned by the configured telephony account.

- `--voice`
  Optional.
  Defaults to `alloy`.
  Must match a supported configured voice ID.

- `--prompt-file`
  Optional.
  Plain text file containing the system prompt that defines the agent's role, behavior, and constraints.

- `--objective`
  Required unless `PHONE_FRIEND_DEFAULT_OBJECTIVE` is set to a non-empty value.
  A one-line goal for the call, such as:
  `Book a demo for next week if the recipient is interested.`

- `--disclosure`
  Optional.
  Defaults to `off`.
  `on` enables the fixed disclosure message before conversation begins.

- `--transcript`
  Optional.
  Defaults to `on`.

- `--recording`
  Optional.
  Defaults to `off`.

- `--max-duration-seconds`
  Optional.
  Defaults to `1800`.
  Must be between `30` and `7200`.

- `--greeting-timeout-seconds`
  Optional.
  Defaults to `2.0`.
  Must be between `0` and `5`.
  Defines how long the system waits for a finalized initial callee greeting before the AI starts speaking.

- `--post-turn-silence-seconds`
  Optional.
  Defaults to `5`.
  Must be between `1` and `15`.
  Defines how long the system waits after an agent turn completes before issuing one silence reprompt if the callee has not started speaking.

- `--caption-mode`
  Optional.
  Defaults to `final`.
  `off` disables live transcript display.
  `final` shows only finalized transcript segments.
  `partial` shows low-latency partial transcript updates.

- `--backend-timeout-seconds`
  Optional.
  Defaults to `15`.
  Applies to control-plane requests, not the full call duration.

### Additional Commands

```bash
phone-friend config show
phone-friend calls show <call-id>
```

These are out of MVP acceptance scope and should not block implementation of `call`.

## CLI UX Specification

### Startup Flow
When `phone-friend call ...` runs, the CLI must do the following:
1. Parse and validate arguments.
2. Validate environment variables and local config.
3. Resolve effective objective and effective source number.
4. Read prompt file if provided.
5. Create local artifact directory.
6. Request call session creation from backend.
7. Render returned call ID and initial state.
8. Begin receiving event stream updates.
9. Render transcript and state updates until the call ends.
10. Accept keyboard controls for hangup and caption toggle.

The CLI must not require microphone or speaker access in MVP.

### Terminal Output Contract
Minimum output:

```text
Session: call_123
Destination: +14165551234
From: +14165550000
State: validating
State: dialing
State: ringing
State: answered
State: disclosure_playing
State: active
Controls: press q to hang up, c to toggle captions
```

During the call:
- display transcript lines prefixed `Agent:` and `Them:`
- display state changes immediately
- do not display superseded partial transcript lines after finalization

On completion:

```text
State: completed
Duration: 252s
End reason: remote_hangup
Transcript: ./calls/call_123/transcript.md
Metadata: ./calls/call_123/metadata.json
```

### Interactive Controls
- `q`: hang up immediately
- `c`: toggle live caption visibility

`Ctrl-C` must:
- send hangup if the call is active or connecting,
- wait up to 2 seconds for cleanup,
- then exit with code `130`.

## Functional Requirements

### FR-1 Call Initiation
- The system must accept a destination number from the CLI.
- The system must require an effective objective for every call.
- The system must reject invalid phone numbers before backend contact.
- The system must reject non-`+1` numbers in MVP.
- The system must create exactly one backend call session per invocation.

### FR-2 Call Lifecycle
- The system must surface these states:
  - `VALIDATING`
  - `DIALING`
  - `RINGING`
  - `ANSWERED`
  - `DISCLOSURE_PLAYING`
  - `ACTIVE`
  - `COMPLETED`
  - `FAILED`
- The system must surface these end reasons:
  - `remote_hangup`
  - `operator_hangup`
  - `busy`
  - `no_answer`
  - `invalid_number`
  - `provider_error`
  - `media_error`
  - `max_duration_reached`
  - `compliance_block`
  - `voicemail`
  - `agent_completed`

### FR-3 Agent Conversation Loop
- After answer, the system must either:
  - wait for a finalized callee greeting within the greeting window and then respond, or
  - if no greeting occurs, generate and speak the first AI utterance.
- For each finalized callee utterance, the backend must send the utterance and conversation history to the AI runtime.
- The AI runtime must produce the next assistant message.
- The system must synthesize the assistant message into speech and play it to the callee.
- The system must continue this loop until a termination condition occurs.
- The agent must not speak over itself; only one TTS response may be active at a time.
- The AI runtime must be able to emit a structured decision that the call should end after the current or next polite closing utterance.

### FR-4 Turn Taking
- The system must not trigger a new AI response until the prior AI response is complete or interrupted.
- If the callee begins speaking while TTS playback is active, the system must interrupt TTS playback immediately and prioritize the callee input.
- The interrupted AI utterance must be discarded rather than resumed later.
- The next AI response must be generated using the conversation state available after interruption.
- Any detected callee speech during active TTS playback is sufficient to trigger interruption.
- Partial callee transcript may be used internally for responsiveness, but only finalized callee transcript may be treated as authoritative conversation state for the next full response generation.
- If interruption occurs before a meaningful portion of agent audio is heard, the interrupted utterance still counts as discarded and must not resume.
- After an agent turn completes, if no callee speech begins within `post_turn_silence_seconds`, the system may generate one short silence reprompt.
- Only one silence reprompt is allowed per completed agent turn.
- If the callee remains silent after the silence reprompt, the system must wait silently until another terminal condition or callee input occurs.
- Silence reprompts must use a fixed implementation template in MVP, not freeform model generation.

### FR-5 Transcription
- The system must transcribe callee speech when transcript mode is enabled.
- The system must record agent speech text as transcript entries.
- Transcript entries must identify speaker as `agent`, `callee`, or `system`.
- The CLI must optionally show live transcript segments.
- `transcript.md` must contain finalized lines only.
- `transcript.jsonl` may include partial lines only when marked `"final": false`.
- `transcript.jsonl` may also include machine-readable runtime events relevant to call reconstruction and debugging.

### FR-6 Prompting
- The system must support a default system prompt.
- The system must support overriding the system prompt via `--prompt-file`.
- The system must support an additional call objective via `--objective`.
- The effective prompt sent to the model must be constructed in fixed structured sections in this order:
  - fixed system behavior rules,
  - role/persona section,
  - explicit objective section,
  - hard constraints section,
  - conversation transcript section,
  - current turn instruction section.
- The fixed system behavior rules must explicitly encode the bounded conversational constraints defined in `RD-11 Agent Autonomy Boundary`.
- The user-supplied prompt file, if present, may populate only the role/persona section and must not replace the fixed system behavior rules or hard constraints.
- The user-supplied objective, if present, must populate only the explicit objective section.
- The system must reject call start if no effective objective is available after resolving CLI arguments and local defaults.
- The current turn instruction section must explicitly tell the model whether it is:
  - responding to the latest callee utterance, or
  - initiating because no valid callee opening utterance was received.
- The effective prompt must explicitly instruct the model when it is allowed or required to end the call, according to `RD-12 Call Completion Boundary`.
- The implementation must not use the model to generate silence reprompts or terminal closing templates in MVP.

### FR-7 Compliance Controls
- The system must reject calls to numbers not in the allowlist when allowlist mode is enabled.
- The system must reject call start if recording is requested but environment policy forbids it.
- If disclosure is enabled, the system must play disclosure before the first AI conversational utterance.
- If the recipient asks not to be contacted, the system must terminate the call after one polite closing utterance or immediately if no closing utterance can be generated.

### FR-8 Persistence
- The CLI must write metadata for every attempted call.
- The CLI must write transcript artifacts for completed or failed calls where transcript data exists.
- The CLI must create a deterministic artifact directory per call ID before dialing starts.

### FR-9 Error Handling
- User-facing errors must be actionable.
- Provider and media failures must be logged with machine-readable codes.
- The CLI must never dump raw stack traces by default.
- If session creation fails, the CLI must exit non-zero with a concise error block.
- MVP runtime behavior must be fail-fast with no automatic retries for STT, TTS, model generation, or media runtime failures.

## Non-Functional Requirements

### Performance
- Time from command execution to backend session creation: target under 2 seconds.
- Time from session creation to dialing start: target under 2 seconds.
- Median callee utterance finalization to agent speech start: target under 1500 ms in MVP.

### Reliability
- Successful setup rate for valid, reachable numbers: target 95% or better in controlled test environments.
- Artifact write success rate: target 99% or better for completed calls.

### Security
- Secrets must come from environment variables or local config excluded from version control.
- The system must never log API secrets, bearer tokens, or auth headers.
- Local artifact files must be written with local-user readable permissions only.

### Operability
- Every call must have a unique call ID.
- Logs must include timestamps and call ID.
- All timestamps must be ISO 8601 UTC strings.

## System Architecture

### Components
1. CLI client
2. Backend control plane
3. Telephony adapter
4. Media runtime
5. STT/TTS runtime
6. AI conversation runtime
7. Local artifact writer

### Component Responsibilities

#### 1. CLI Client
- Parse commands and flags
- Validate local config
- Create local artifact directory
- Connect to backend event stream
- Render state and transcript
- Send hangup control

#### 2. Backend Control Plane
- Authenticate client requests
- Enforce policy
- Create call record
- Start telephony session
- Publish event stream
- Return final call summary data

#### 3. Telephony Adapter
- Create outbound PSTN call
- track provider state callbacks
- stream callee audio into media runtime
- play synthesized AI audio to callee
- terminate call on request or timeout
- implement Twilio-specific outbound calling and callback handling for MVP

#### 4. Media Runtime
- Coordinate turn taking
- receive callee audio stream
- forward audio to transcription
- receive synthesized agent audio
- interrupt playback when needed

#### 5. STT/TTS Runtime
- Perform streaming speech-to-text on callee audio
- Perform text-to-speech for system disclosure and agent replies
- implement ElevenLabs-specific speech integration for MVP

#### 6. AI Conversation Runtime
- Build model input from prompt, objective, and transcript
- Generate next agent response
- Decide when the conversation should end

#### 7. Local Artifact Writer
- Write `metadata.json`
- Write `transcript.md`
- Write `transcript.jsonl`
- Write recording if enabled

## Required State Machines

### Call State Machine

```text
VALIDATING -> DIALING
DIALING -> RINGING
DIALING -> FAILED
RINGING -> ANSWERED
RINGING -> FAILED
ANSWERED -> DISCLOSURE_PLAYING
ANSWERED -> ACTIVE         # only when disclosure is disabled
DISCLOSURE_PLAYING -> ACTIVE
ACTIVE -> COMPLETED
ACTIVE -> FAILED
ANY NON-TERMINAL -> FAILED
```

State transition timing rules:
- `VALIDATING -> DIALING` immediately after backend session creation succeeds and outbound call placement begins
- `DIALING -> RINGING` when the provider reports outbound ringing
- `RINGING -> ANSWERED` when the provider reports answered call media
- `ANSWERED -> DISCLOSURE_PLAYING` immediately if disclosure is enabled
- `ANSWERED -> ACTIVE` immediately if disclosure is disabled
- `DISCLOSURE_PLAYING -> ACTIVE` immediately after disclosure playback completes successfully

Mapped end reasons:
- `FAILED` with `busy`
- `FAILED` with `no_answer`
- `FAILED` with `invalid_number`
- `FAILED` with `provider_error`
- `FAILED` with `media_error`
- `FAILED` with `compliance_block`
- `FAILED` with `voicemail`
- `COMPLETED` with `operator_hangup`
- `COMPLETED` with `remote_hangup`
- `COMPLETED` with `max_duration_reached`
- `COMPLETED` with `agent_completed`

Exact end reason rules:
- `busy`: provider reports busy line
- `no_answer`: ringing ends without answer and without busy signal
- `invalid_number`: destination is rejected as invalid by validation or provider
- `provider_error`: telephony provider fails to create, maintain, or terminate the call for non-media reasons
- `media_error`: active media runtime, streaming, playback, or orchestration failure during the call
- `compliance_block`: call is blocked before or during setup by policy enforcement
- `voicemail`: provider explicitly signals answering machine detection
- `operator_hangup`: CLI operator explicitly terminates the call
- `remote_hangup`: callee or provider-terminated remote end closes the call after answer
- `max_duration_reached`: system terminates because configured maximum duration elapsed
- `agent_completed`: AI reaches a valid completion boundary and ends the call intentionally

End reason precedence rules:
- If a terminal failure occurs, use the failure end reason rather than `agent_completed`
- If operator hangup and remote hangup race, prefer `operator_hangup` when the CLI control was accepted first
- If max duration fires while the call is still active, use `max_duration_reached`

### Agent Turn State Machine

```text
IDLE -> GENERATING
GENERATING -> SPEAKING
SPEAKING -> IDLE
SPEAKING -> INTERRUPTED
INTERRUPTED -> GENERATING
ANY NON-TERMINAL -> FAILED
```

Interruption rules:
- any detected callee speech during `SPEAKING` triggers immediate transition to `INTERRUPTED`
- interrupted agent output is permanently discarded
- no paused or resumable playback state exists in MVP
- the next transition to `GENERATING` must use finalized callee transcript when available

Conversation start behavior inside `ACTIVE`:
- if disclosure is disabled, start greeting window immediately on `ANSWERED`
- if disclosure is enabled, start greeting window after `DISCLOSURE_PLAYING`
- if a finalized callee transcript is produced from speech begun during greeting window, first agent generation waits for that input
- if greeting window expires without a valid finalized greeting, agent generation starts without callee input

Conversation timing rules:
- `GREETING_WAIT` begins immediately on entry into `ACTIVE`
- `GREETING_WAIT` lasts exactly `greeting_timeout_seconds`
- if a valid finalized callee greeting is produced from speech begun during `GREETING_WAIT`, `agent.generation_started` must be emitted immediately after transcript finalization
- if `GREETING_WAIT` expires without a valid finalized greeting, `agent.generation_started` must be emitted immediately on expiry
- for any finalized callee utterance outside `GREETING_WAIT`, `agent.generation_started` must be emitted immediately after transcript finalization
- `agent.speaking_started` must be emitted immediately before TTS playback begins
- silence alone must not terminate the call in MVP
- after each completed non-interrupted agent turn, the silence timer begins
- if callee speech begins before the silence timer expires, the silence timer is cancelled
- if the silence timer expires, one silence reprompt may be generated
- after the silence reprompt completes, no second silence reprompt may be generated for that same turn cycle

## Backend API Contract

### `POST /v1/calls`
Creates a call session.

Required request fields:
- `destination`
- `from`
- `voice`
- `objective`
- `disclosure`
- `transcript`
- `recording`
- `max_duration_seconds`
- `greeting_timeout_seconds`
- `post_turn_silence_seconds`
- `caption_mode`

Optional request fields:
- `prompt`

Request body:

```json
{
  "destination": "+14165551234",
  "from": "+14165550000",
  "voice": "alloy",
  "prompt": "You are a polite outbound calling agent.",
  "objective": "Call the recipient and ask whether they are available for a product demo next week.",
  "disclosure": true,
  "transcript": true,
  "recording": false,
  "max_duration_seconds": 1800,
  "greeting_timeout_seconds": 2,
  "post_turn_silence_seconds": 5,
  "caption_mode": "final"
}
```

Response body:

```json
{
  "call_id": "call_123",
  "state": "VALIDATING",
  "events_url": "/v1/calls/call_123/events",
  "control_url": "/v1/calls/call_123/control"
}
```

Validation rules:
- return `201` on success
- return `400` for malformed input
- return `400` for unknown voice IDs
- return `403` for policy violations
- `destination` must be E.164 and start with `+1`
- `from` must be E.164 and start with `+1`
- `voice` must be a known configured voice ID
- `objective` must be non-empty after trimming and no longer than `500` characters
- `disclosure`, `transcript`, and `recording` must be booleans
- `max_duration_seconds` must be an integer between `30` and `7200`
- `greeting_timeout_seconds` must be a number between `0` and `5`
- `post_turn_silence_seconds` must be an integer between `1` and `15`
- `caption_mode` must be one of `off`, `final`, or `partial`
- `prompt`, if present, must be non-empty after trimming

Validation error shape:

```json
{
  "error": {
    "code": "invalid_request",
    "message": "objective must be non-empty",
    "field": "objective"
  }
}
```

Status code rules:
- `201` on success
- `400` for malformed or validation failure
- `403` for policy block
- `404` for unknown call on follow-up routes
- `409` for control action on terminal call
- `500` for internal backend failure

## Provider Integration Decisions

### Telephony Provider: Twilio
Twilio is the only telephony provider in MVP.

Responsibilities:
- place outbound PSTN calls
- report call progress events
- report terminal call status
- provide call audio connectivity for the media runtime

Twilio-specific implementation rules:
- use Twilio call SID as the provider call identifier stored in metadata when available
- Twilio callback events must be normalized into the internal event contract before reaching the CLI or artifacts
- Twilio error payloads must not be exposed directly to the CLI

### Speech Provider: ElevenLabs
ElevenLabs is the only speech provider in MVP.

Responsibilities:
- streaming or near-real-time transcription of callee speech
- text-to-speech synthesis for disclosure, silence reprompt, agent replies, and closing templates

ElevenLabs-specific implementation rules:
- all outbound spoken audio to the callee must be synthesized through the configured ElevenLabs voice
- STT and TTS failures from ElevenLabs must map into internal failure codes, not provider-native public error contracts
- the implementation must not mix providers for STT and TTS in MVP

### Model Runtime Decision
The conversation model runtime is backend-controlled and must be isolated behind an internal `ConversationRuntime` interface.

Rules:
- the CLI must not know which model provider is used
- the telephony adapter must not call the model directly
- the speech adapter must not own conversation logic
- all conversation decisions must flow through one backend conversation runtime module

### `GET /v1/calls/{call_id}/events`
Server-sent events stream.

Event types:
- `call.state_changed`
- `call.ended`
- `transcript.segment`
- `transcript.finalized`
- `agent.generation_started`
- `agent.generation_completed`
- `agent.speaking_started`
- `agent.speaking_interrupted`
- `media.warning`
- `media.error`
- `call.heartbeat`

Example transcript event:

```json
{
  "type": "transcript.finalized",
  "call_id": "call_123",
  "timestamp": "2026-04-14T21:18:12Z",
  "speaker": "callee",
  "text": "Hello?"
}
```

Example agent generation event:

```json
{
  "type": "agent.generation_completed",
  "call_id": "call_123",
  "timestamp": "2026-04-14T21:18:14Z",
  "text": "Hello. I'm calling to ask whether you have 10 minutes next week for a demo."
}
```

Example agent speaking event:

```json
{
  "type": "agent.speaking_started",
  "call_id": "call_123",
  "timestamp": "2026-04-14T21:18:14Z",
  "text": "Hello. I'm calling to ask whether you have 10 minutes next week for a demo."
}
```

### Event Contract Rules
- Event payloads must be stable, machine-readable, and provider-agnostic.
- The backend must not expose raw provider callback payloads directly in the event stream contract.
- Every event must include:
  - `type`
  - `call_id`
  - `timestamp`
- Transcript events must include speaker and text fields.
- `call.ended` must include terminal state and end reason.
- `agent.generation_completed` must include the finalized agent text selected for speaking.
- `agent.speaking_interrupted` must indicate that current playback was discarded.
- `media.warning` and `media.error` must include a machine-readable code and a concise message.

### CLI Event Rendering Rules
- The CLI must render:
  - `call.state_changed`
  - `call.ended`
  - `transcript.segment` when caption mode allows it
  - `transcript.finalized`
- The CLI may choose not to visibly render:
  - `agent.generation_started`
  - `agent.generation_completed`
  - `agent.speaking_started`
  - `agent.speaking_interrupted`
  - `call.heartbeat`
- Even when not visibly rendered, those events may still be written to machine-readable artifacts.

### Caption Mode Rules
- `caption_mode=off`
  - do not render transcript segments or finalized transcript lines live in the terminal
  - still write transcript artifacts if transcript capture is enabled

- `caption_mode=final`
  - render only finalized transcript lines
  - do not render partial transcript segments

- `caption_mode=partial`
  - render partial transcript segments while they are provisional
  - replace or suppress superseded partial content once the finalized line arrives
  - finalized transcript line is the only durable visible line for that utterance in terminal history

### Exact Event Payload Schemas

Base event envelope for every event:

```json
{
  "type": "string",
  "call_id": "call_123",
  "timestamp": "2026-04-14T21:18:14Z"
}
```

#### `call.state_changed`
Required fields:
- `type`
- `call_id`
- `timestamp`
- `state`

Optional fields:
- `previous_state`

Example:

```json
{
  "type": "call.state_changed",
  "call_id": "call_123",
  "timestamp": "2026-04-14T21:18:08Z",
  "state": "ANSWERED",
  "previous_state": "RINGING"
}
```

#### `call.ended`
Required fields:
- `type`
- `call_id`
- `timestamp`
- `state`
- `end_reason`

Optional fields:
- `duration_seconds`
- `message`

Example:

```json
{
  "type": "call.ended",
  "call_id": "call_123",
  "timestamp": "2026-04-14T21:20:12Z",
  "state": "COMPLETED",
  "end_reason": "agent_completed",
  "duration_seconds": 132
}
```

#### `transcript.segment`
Required fields:
- `type`
- `call_id`
- `timestamp`
- `speaker`
- `text`
- `final`

Rules:
- `final` must be `false`

Example:

```json
{
  "type": "transcript.segment",
  "call_id": "call_123",
  "timestamp": "2026-04-14T21:18:12Z",
  "speaker": "callee",
  "text": "Hello",
  "final": false
}
```

#### `transcript.finalized`
Required fields:
- `type`
- `call_id`
- `timestamp`
- `speaker`
- `text`
- `final`

Rules:
- `final` must be `true`

Example:

```json
{
  "type": "transcript.finalized",
  "call_id": "call_123",
  "timestamp": "2026-04-14T21:18:12Z",
  "speaker": "callee",
  "text": "Hello?",
  "final": true
}
```

#### `agent.generation_started`
Required fields:
- `type`
- `call_id`
- `timestamp`
- `turn_id`

Optional fields:
- `trigger`

Allowed `trigger` values for MVP:
- `callee_utterance`
- `greeting_timeout`
- `repair_followup`

Example:

```json
{
  "type": "agent.generation_started",
  "call_id": "call_123",
  "timestamp": "2026-04-14T21:18:13Z",
  "turn_id": "turn_2",
  "trigger": "callee_utterance"
}
```

#### `agent.generation_completed`
Required fields:
- `type`
- `call_id`
- `timestamp`
- `turn_id`
- `text`

Optional fields:
- `should_end_call`
- `end_reason`

Example:

```json
{
  "type": "agent.generation_completed",
  "call_id": "call_123",
  "timestamp": "2026-04-14T21:18:14Z",
  "turn_id": "turn_2",
  "text": "Hello. I'm calling to ask whether you have 10 minutes next week for a demo.",
  "should_end_call": false
}
```

#### `agent.speaking_started`
Required fields:
- `type`
- `call_id`
- `timestamp`
- `turn_id`
- `text`

Example:

```json
{
  "type": "agent.speaking_started",
  "call_id": "call_123",
  "timestamp": "2026-04-14T21:18:14Z",
  "turn_id": "turn_2",
  "text": "Hello. I'm calling to ask whether you have 10 minutes next week for a demo."
}
```

#### `agent.speaking_interrupted`
Required fields:
- `type`
- `call_id`
- `timestamp`
- `turn_id`

Optional fields:
- `reason`

Allowed `reason` values for MVP:
- `callee_barge_in`

Example:

```json
{
  "type": "agent.speaking_interrupted",
  "call_id": "call_123",
  "timestamp": "2026-04-14T21:18:15Z",
  "turn_id": "turn_2",
  "reason": "callee_barge_in"
}
```

#### `media.warning`
Required fields:
- `type`
- `call_id`
- `timestamp`
- `code`
- `message`

#### `media.error`
Required fields:
- `type`
- `call_id`
- `timestamp`
- `code`
- `message`

#### `call.heartbeat`
Required fields:
- `type`
- `call_id`
- `timestamp`

### `POST /v1/calls/{call_id}/control`
Accepted actions:

```json
{ "action": "hangup" }
```

```json
{ "action": "captions", "value": false }
```

Behavior:
- return `202` when action is accepted
- return `409` if the call is already terminal
- return `404` if the call does not exist

## Prompt Contract

### Fixed System Rules
The system must prepend fixed rules instructing the model to:
- identify itself truthfully as an AI system when asked,
- follow the provided objective,
- stay on topic,
- be concise and conversational,
- avoid fabricating facts not present in prompt or conversation,
- ask follow-up questions only when directly relevant to the objective,
- answer recipient questions only when directly supported by prompt, objective, or transcript,
- avoid promising external actions unless explicitly allowed in the prompt,
- end the conversation politely when the objective is complete or the recipient declines,
- end the conversation politely if the recipient asks to stop, asks not to be contacted, or asks to end the call,
- stop after limited repair attempts if the conversation is no longer productively recoverable,
- never claim to be a human.

### Fixed Response Templates
The following fixed text templates must be used in MVP.

Silence reprompt template:

```text
Hello? Are you still there?
```

Polite closing templates by condition:

- objective completed:

```text
Thanks for your time. Goodbye.
```

- recipient declined:

```text
Understood. Thanks for your time. Goodbye.
```

- recipient asked to end call:

```text
Of course. Goodbye.
```

- recipient asked not to be contacted:

```text
Understood. We will not continue this call. Goodbye.
```

- irrecoverably unproductive conversation:

```text
I don't think I can help further on this call. Goodbye.
```

Template rules:
- These templates are fixed in MVP.
- The implementation must not ask the model to generate alternative silence reprompt or closing language in MVP.
- The implementation may hang up without a closing utterance only if runtime or media failure prevents playback.

### Repair Attempt Rule
- A repair attempt means one agent utterance intended to recover from confusion, misunderstanding, or off-topic drift.
- MVP maximum repair attempts: `2` consecutive repair attempts.
- If the second consecutive repair attempt fails to restore productive conversation, the next agent action must be a polite closing and call termination.

### Structured Prompt Template
Every model call must use the following logical structure:

1. `SYSTEM RULES`
Contains fixed internal behavior rules. This section is always present and not user-overridable.

2. `ROLE / PERSONA`
Contains either:
- the default prompt persona, or
- the contents of `--prompt-file`

3. `OBJECTIVE`
Contains the explicit call goal from `--objective` if provided, otherwise an empty or default objective.

4. `HARD CONSTRAINTS`
Contains explicit non-negotiable rules such as:
- do not invent facts,
- do not claim to be human,
- stay within scope,
- do not promise unsupported actions,
- end politely when done or declined.

5. `CONVERSATION HISTORY`
Contains the chronological transcript accumulated so far, using speaker labels `system`, `agent`, and `callee`.

6. `TURN INSTRUCTION`
Contains one explicit instruction for the current generation step:
- `Respond to the callee's latest utterance.`
- or `No valid opening utterance was received from the callee. Start the conversation now.`

### Canonical Prompt Assembly Text
The implementation must assemble model input using the following literal section headings and semantics.

Section 1:

```text
SYSTEM RULES
You are running as an autonomous outbound AI phone agent.
Follow the objective exactly.
Stay within scope.
Do not invent facts.
Do not claim to be human.
Answer only with information supported by the prompt or conversation.
Ask follow-up questions only when directly relevant.
Do not promise unsupported actions.
End politely when the objective is complete, declined, or no longer achievable.
If the recipient asks not to be contacted, end the call politely.
```

Section 2:

```text
ROLE / PERSONA
<default prompt text or prompt-file contents>
```

Section 3:

```text
OBJECTIVE
<resolved objective text>
```

Section 4:

```text
HARD CONSTRAINTS
- Bounded conversational scope only.
- No external tools.
- No unsupported commitments.
- Maximum 2 consecutive repair attempts.
- If greeting timeout expired without valid callee greeting, initiate the conversation.
```

Section 5:

```text
CONVERSATION HISTORY
system: ...
agent: ...
callee: ...
```

Section 6:

```text
TURN INSTRUCTION
Respond to the callee's latest utterance.
```

or:

```text
TURN INSTRUCTION
No valid opening utterance was received from the callee. Start the conversation now.
```

### Prompt Section Rules
- The implementation must not allow the user prompt file to remove or override `SYSTEM RULES` or `HARD CONSTRAINTS`.
- The implementation must not inline objective text into persona text.
- The implementation must preserve section ordering exactly.
- The implementation must include the full conversation history available for the current call unless truncated by an explicit future token-budget policy.
- Speaker labels in conversation history must match transcript roles exactly.

### Default Prompt
If no prompt file is supplied, the system must use:

```text
You are an autonomous outbound AI phone agent.
You are speaking live to a real person over the phone.
State your purpose clearly, be concise, and stay conversational.
Never claim to be human.
If the recipient declines, says they are busy, or asks not to be contacted, end politely.
When the objective is complete or no longer achievable, end the call politely.
```

This default prompt populates the `ROLE / PERSONA` section only.

## Artifact Specification

### Directory Layout

```text
calls/
  call_123/
    metadata.json
    transcript.md
    transcript.jsonl
    recording.wav        # only when recording is enabled
```

### `metadata.json`
Required fields:

```json
{
  "call_id": "call_123",
  "destination": "+14165551234",
  "from": "+14165550000",
  "voice": "alloy",
  "state": "COMPLETED",
  "end_reason": "agent_completed",
  "objective": "Call the recipient and ask whether they are available for a product demo next week.",
  "disclosure_enabled": true,
  "recording_enabled": false,
  "transcript_enabled": true,
  "greeting_timeout_seconds": 2,
  "post_turn_silence_seconds": 5,
  "started_at": "2026-04-14T21:18:00Z",
  "answered_at": "2026-04-14T21:18:08Z",
  "ended_at": "2026-04-14T21:20:12Z",
  "duration_seconds": 132
}
```

Optional fields:
- `prompt_file_path`
- `artifact_root`
- `provider_call_id`
- `final_agent_turn_id`
- `transcript_path`
- `transcript_jsonl_path`
- `recording_path`
- `failure_code`
- `failure_message`

Metadata rules:
- `state` in final metadata must always be terminal: `COMPLETED` or `FAILED`
- `end_reason` must always be present in final metadata
- `answered_at` may be `null` if the call never reaches `ANSWERED`
- `duration_seconds` must be calculated as `ended_at - started_at`
- artifact paths should be relative to the CLI working directory when practical
- `failure_code` and `failure_message` should be present when `state` is `FAILED`

### `transcript.md`

```markdown
# Transcript

- 2026-04-14T21:18:08Z system: Hello. This is an AI voice calling system.
- 2026-04-14T21:18:11Z agent: Hello, I'm calling to see whether you would be open to a demo next week.
- 2026-04-14T21:18:16Z callee: Maybe. What is this about?
```

Rules:
- finalized entries only
- strict chronological order by event timestamp
- include disclosure if played
- only speaker utterances with roles `system`, `agent`, and `callee`

### `transcript.jsonl`
`transcript.jsonl` is the machine-readable event stream artifact for the call.

Allowed record categories:
- finalized utterance records
- partial transcript records
- runtime event records

Required fields for utterance records:
- `timestamp`
- `type`
- `speaker`
- `text`
- `final`

Allowed `type` values for utterance records:
- `utterance`
- `partial_utterance`

Allowed `speaker` values:
- `system`
- `agent`
- `callee`

Allowed runtime event types:
- `call_state`
- `agent_generation_started`
- `agent_generation_completed`
- `agent_speaking_started`
- `tts_interrupted`
- `call_ended`

Rules:
- `transcript.md` must never include partial utterances or runtime events
- `transcript.jsonl` may include partial utterances and runtime events
- all `transcript.jsonl` records must be written in chronological order
- runtime event records must include a `type` and `timestamp`
- `call_ended` records must include `end_reason`
- duplicate finalized utterances with identical `speaker`, `text`, and `timestamp` must not be written twice
- if a partial utterance is later finalized, both may appear in `transcript.jsonl`, but only the finalized utterance may appear in `transcript.md`
- if two records have identical timestamps, ordering must be resolved deterministically by this precedence:
  1. `call_state`
  2. `utterance` or `partial_utterance` with speaker `system`
  3. `utterance` or `partial_utterance` with speaker `agent`
  4. `utterance` or `partial_utterance` with speaker `callee`
  5. `agent_generation_started`
  6. `agent_generation_completed`
  7. `agent_speaking_started`
  8. `tts_interrupted`
  9. `call_ended`

## Environment Variables
- `PHONE_FRIEND_API_KEY`
- `PHONE_FRIEND_BASE_URL`
- `PHONE_FRIEND_DEFAULT_FROM_NUMBER`
- `PHONE_FRIEND_DEFAULT_VOICE`
- `PHONE_FRIEND_DEFAULT_OBJECTIVE`
- `PHONE_FRIEND_DISCLOSURE_DEFAULT`
- `PHONE_FRIEND_ALLOWLIST_MODE`
- `PHONE_FRIEND_ALLOWLIST_PATH`
- `PHONE_FRIEND_RECORDING_ALLOWED`
- `PHONE_FRIEND_ARTIFACT_ROOT`
- `PHONE_FRIEND_LOG_LEVEL`
- `TWILIO_ACCOUNT_SID`
- `TWILIO_AUTH_TOKEN`
- `TWILIO_FROM_NUMBER`
- `ELEVENLABS_API_KEY`
- `ELEVENLABS_VOICE_ID`

Environment semantics:
- `PHONE_FRIEND_DEFAULT_OBJECTIVE` may provide the effective objective if `--objective` is omitted.
- `PHONE_FRIEND_DISCLOSURE_DEFAULT` may be `on` or `off` in MVP. Default is `off`.
- `PHONE_FRIEND_LOG_LEVEL` may be `debug`, `info`, `warn`, or `error`.
- `TWILIO_FROM_NUMBER` may be mapped into `PHONE_FRIEND_DEFAULT_FROM_NUMBER` by local configuration.
- `ELEVENLABS_VOICE_ID` may be mapped into `PHONE_FRIEND_DEFAULT_VOICE` by local configuration.

## Policy Rules

### Allowlist Mode
If `PHONE_FRIEND_ALLOWLIST_MODE=true`, the destination number must appear in the allowlist file, one E.164 number per line.

Default:
- `PHONE_FRIEND_ALLOWLIST_MODE=false`

### Recording Policy
If `PHONE_FRIEND_RECORDING_ALLOWED=false`, `--recording on` must fail before call creation.

Default:
- recording requested by CLI defaults to `off`

## Failure Handling

### Failure Policy
- MVP uses fail-fast runtime behavior.
- The implementation must not automatically retry STT, TTS, model generation, or media runtime operations during an active call.
- If an active-call dependency fails and the call is not already terminal, the system must terminate the call rather than continue in degraded mode.
- Provider or network disconnect during an active call must be treated as terminal failure unless the provider has already emitted a clean terminal call end.

### Preflight Failure
The CLI must exit before creating a call if any of the following fail:
- invalid destination format
- invalid source number format
- missing API key
- missing backend base URL
- missing effective objective
- invalid prompt file path
- policy rejection

### Runtime Failure
If any of these fail during a call:
- telephony provider failure
- STT failure
- TTS failure
- model failure
- event stream disconnect
- artifact write failure

Then the system must:
1. emit a terminal failure state if not already terminal,
2. terminate provider resources where possible,
3. write available metadata,
4. print a concise failure summary,
5. exit non-zero.

No automatic retry loop is allowed in MVP for the above runtime failures.

Failure summary format:

```text
State: failed
End reason: media_error
Message: lost connection to media runtime
Metadata: ./calls/call_123/metadata.json
```

### Failure Code Enum
Allowed machine-readable `failure_code` values in MVP:
- `backend_session_creation_failed`
- `provider_call_creation_failed`
- `provider_stream_failed`
- `stt_failed`
- `tts_failed`
- `model_failed`
- `event_stream_disconnected`
- `artifact_write_failed`
- `policy_blocked`
- `invalid_configuration`

Rules:
- `failure_code` should map one-to-one to the primary failure cause recorded in final metadata
- `failure_message` should be concise and operator-readable

## Testing Requirements

### Unit Tests
- phone number validation
- flag validation
- disclosure override policy
- allowlist enforcement
- state transition validation
- prompt composition
- artifact path generation
- bounded autonomy prompt composition
- structured prompt section ordering
- transcript artifact separation rules

### Integration Tests
- session creation request
- event stream consumption
- call control dispatch
- transcript artifact writing
- metadata artifact writing
- agent first-turn behavior
- prompt payload construction for response turn and initiate turn
- immediate barge-in state transition handling
- runtime event emission into `transcript.jsonl`
- fail-fast runtime failure handling without retries

### End-to-End Tests
Must cover:
- successful outbound call with mocked telephony and mocked model runtime
- busy/no-answer failure path
- operator hangup
- disclosure enabled path
- greeting-first path where callee answers with a greeting
- silence-first path where agent initiates after greeting timeout
- noise-during-greeting-window path where the agent still initiates
- callee interruption of TTS
- interruption before meaningful agent audio is heard
- single silence reprompt after post-turn silence timeout
- no repeated silence reprompts for the same turn cycle
- agent-completed termination
- recipient decline termination
- do-not-contact termination
- irrecoverable conversation termination after max repair attempts
- model failure causes terminal call failure without retry
- TTS failure causes terminal call failure without retry
- out-of-scope recipient question where the agent redirects or ends politely

## Acceptance Criteria

### AC-1 CLI Invocation
Running:

```bash
phone-friend call +14165551234 --from +14165550000 --objective "Ask whether they are available for a short demo next week."
```

must either:
- begin a valid call session and show call state updates, or
- fail fast with a clear validation or configuration error.

### AC-2 Autonomous Conversation
For a successfully answered call:
- if disclosure is enabled, the callee must hear the disclosure before the first agent message,
- if a finalized callee greeting is produced during `GREETING_WAIT`, the AI agent must respond to that greeting,
- if the callee is silent at answer, the AI agent must initiate after the greeting timeout,
- the AI agent must respond to callee speech without operator intervention,
- the AI agent must end the call when the objective is achieved, when the recipient clearly declines, when the recipient asks to end, when the recipient asks not to be contacted, or when the maximum repair attempt rule is exhausted,
- the operator must be able to hang up from the CLI.

### AC-3 Artifacts
After any completed call:
- `metadata.json` must exist,
- `transcript.md` must exist when transcript mode is on,
- the CLI must print artifact locations.

### AC-4 Safety Defaults
By default:
- disclosure is off,
- recording is off,
- transcript is on,
- allowlist mode is off.

### AC-5 Failure Visibility
Any failure path must yield:
- terminal failure state or preflight rejection,
- machine-readable end reason,
- user-readable error summary.

## Recommended Code Layout

```text
src/
  cli/
    commands/
    ui/
  backend/
    api/
    calls/
    policy/
    telephony/
    media/
    runtime/
    providers/
  shared/
    schema/
    events/
    validation/
```

## Recommended Initial Tech Constraints
- Build the CLI and backend in TypeScript.
- Use one backend service for control plane and runtime orchestration.
- Use mocked telephony and mocked model/STT/TTS in early development.
- Do not build a dashboard or database-backed multi-user system in MVP.
- Use Twilio for telephony integration.
- Use ElevenLabs for STT and TTS integration.

## Recommended Repository and Module Layout

```text
src/
  cli/
    commands/
      call.ts
    ui/
    artifacts/
  backend/
    api/
      routes/
      validation/
    calls/
      call-session.ts
      state-machine.ts
    runtime/
      conversation-runtime.ts
      prompt-builder.ts
      turn-manager.ts
    telephony/
      telephony-adapter.ts
      twilio/
        twilio-adapter.ts
        twilio-normalizer.ts
    speech/
      speech-adapter.ts
      elevenlabs/
        elevenlabs-stt.ts
        elevenlabs-tts.ts
    events/
      event-types.ts
      event-publisher.ts
    policy/
      policy-engine.ts
  shared/
    schema/
    validation/
    constants/
```

Module boundary rules:
- `telephony/twilio/*` may depend on Twilio SDK and Twilio-specific callback details
- `speech/elevenlabs/*` may depend on ElevenLabs SDK or HTTP client details
- `runtime/*` must not depend directly on Twilio
- `cli/*` must not depend directly on Twilio or ElevenLabs
- `shared/*` must remain provider-agnostic

## Development Bootstrap Assumptions
- local development may start with mocked telephony and mocked ElevenLabs adapters
- the first real-provider vertical slice should replace telephony with Twilio first, then replace TTS, then replace STT
- provider credentials must come from environment variables, never hard-coded config
- no production deployment assumptions are required for MVP acceptance beyond one working backend environment and one working CLI environment

## CLI Input Resolution Rules
- Effective destination comes only from the positional `<destination>` argument.
- Effective objective resolution order:
  1. `--objective`
  2. `PHONE_FRIEND_DEFAULT_OBJECTIVE`
- If the resolved objective is empty after trimming whitespace, preflight must fail.
- Effective `from` resolution order:
  1. `--from`
  2. `PHONE_FRIEND_DEFAULT_FROM_NUMBER`
- If the resolved `from` value is missing or empty, preflight must fail.

## Objective Constraints
- The effective objective must be plain text.
- Maximum objective length in MVP: `500` characters after trimming.
- If objective text exceeds `500` characters, preflight must fail.
- The objective must describe one primary conversational goal.
- The implementation must not attempt to parse the objective into multiple structured subtasks in MVP.

## Local Artifact Path Rules
- Artifact root resolution order:
  1. `PHONE_FRIEND_ARTIFACT_ROOT`
  2. `./calls`
- Each call must write into a directory named exactly `<artifact_root>/<call_id>/`
- `call_id` must be filesystem-safe ASCII and must not contain path separators
- Required filenames:
  - `metadata.json`
  - `transcript.md`
  - `transcript.jsonl`
- Optional filename when recording is enabled:
  - `recording.wav`
- The CLI must create the call directory before requesting backend call creation
- If the directory already exists for the same `call_id`, preflight must fail rather than overwrite

## Definition of Done for MVP
The MVP is done when a developer can configure credentials, run one CLI command, place a real outbound `+1` call, have the AI agent conduct a live voice conversation with the callee autonomously, handle either a callee-first greeting or initial silence, terminate the call either automatically or from the CLI, and inspect metadata plus transcript artifacts afterward.

## Deferred Decisions
- inbound calling
- autonomous tool use during calls
- multilingual support
- transfer to human
- web dashboard
- multi-tenant auth and billing
- production legal review for disclosure language
