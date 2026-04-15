// src/cli/commands/call.ts
import * as path from 'node:path';
import * as fs from 'node:fs/promises';
import EventSource from 'eventsource';
import { isE164PlusOne } from '../../shared/validation/phone-number.js';
import { DEFAULTS } from '../../shared/constants/defaults.js';
import { ArtifactWriter } from '../artifacts/writer.js';
import { Renderer } from '../ui/renderer.js';
import type { CallEvent } from '../../shared/schema/events.js';

export interface CallCommandOptions {
  from?: string;
  voice?: string;
  promptFile?: string;
  objective?: string;
  disclosure?: string;
  transcript?: string;
  recording?: string;
  maxDurationSeconds?: string;
  greetingTimeoutSeconds?: string;
  postTurnSilenceSeconds?: string;
  captionMode?: string;
  backendTimeoutSeconds?: string;
}

function exitError(code: number, message: string): never {
  console.error(message);
  process.exit(code);
}

export async function runCall(destination: string, opts: CallCommandOptions): Promise<void> {
  // --- Preflight validation ---
  if (!isE164PlusOne(destination)) {
    exitError(1, `Invalid destination: "${destination}". Must be E.164 +1 format (e.g. +14165551234)`);
  }

  const from = opts.from ?? process.env.PHONE_FRIEND_DEFAULT_FROM_NUMBER;
  if (!from) exitError(1, 'Missing source number. Use --from or set PHONE_FRIEND_DEFAULT_FROM_NUMBER');
  if (!isE164PlusOne(from)) exitError(1, `Invalid --from number: "${from}"`);

  const objective = opts.objective ?? process.env.PHONE_FRIEND_DEFAULT_OBJECTIVE ?? '';
  if (!objective.trim()) exitError(1, 'Missing objective. Use --objective or set PHONE_FRIEND_DEFAULT_OBJECTIVE');
  if (objective.trim().length > DEFAULTS.maxObjectiveLength) exitError(1, `Objective exceeds ${DEFAULTS.maxObjectiveLength} characters`);

  let prompt: string | undefined;
  if (opts.promptFile) {
    try {
      prompt = await fs.readFile(opts.promptFile, 'utf8');
    } catch {
      exitError(1, `Cannot read prompt file: ${opts.promptFile}`);
    }
  }

  const baseUrl = process.env.PHONE_FRIEND_BASE_URL;
  if (!baseUrl) exitError(1, 'Missing PHONE_FRIEND_BASE_URL');
  const apiKey = process.env.PHONE_FRIEND_API_KEY;
  if (!apiKey) exitError(1, 'Missing PHONE_FRIEND_API_KEY');

  const voice = opts.voice ?? process.env.PHONE_FRIEND_DEFAULT_VOICE ?? DEFAULTS.voice;
  const disclosure = (opts.disclosure ?? process.env.PHONE_FRIEND_DISCLOSURE_DEFAULT ?? 'off') === 'on';
  const transcript = (opts.transcript ?? 'on') === 'on';
  const recording = (opts.recording ?? 'off') === 'on';
  const maxDuration = parseInt(opts.maxDurationSeconds ?? String(DEFAULTS.maxDurationSeconds));
  const greetingTimeout = parseFloat(opts.greetingTimeoutSeconds ?? String(DEFAULTS.greetingTimeoutSeconds));
  const postTurnSilence = parseInt(opts.postTurnSilenceSeconds ?? String(DEFAULTS.postTurnSilenceSeconds));
  const captionMode = (opts.captionMode ?? DEFAULTS.captionMode) as 'off' | 'final' | 'partial';
  const artifactRoot = process.env.PHONE_FRIEND_ARTIFACT_ROOT ?? './calls';

  if (isNaN(maxDuration)) exitError(1, `Invalid --max-duration-seconds: must be an integer`);
  if (isNaN(greetingTimeout)) exitError(1, `Invalid --greeting-timeout-seconds: must be a number`);
  if (isNaN(postTurnSilence)) exitError(1, `Invalid --post-turn-silence-seconds: must be an integer`);

  const backendTimeout = parseInt(opts.backendTimeoutSeconds ?? String(DEFAULTS.backendTimeoutSeconds));
  if (isNaN(backendTimeout)) exitError(1, `Invalid --backend-timeout-seconds: must be an integer`);

  // --- Create session via backend ---
  let callId: string;
  let eventsUrl: string;
  let controlUrl: string;

  try {
    const response = await fetch(`${baseUrl}/v1/calls`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Api-Key': apiKey },
      body: JSON.stringify({
        destination, from, voice, objective: objective.trim(), prompt,
        disclosure, transcript, recording,
        max_duration_seconds: maxDuration,
        greeting_timeout_seconds: greetingTimeout,
        post_turn_silence_seconds: postTurnSilence,
        caption_mode: captionMode,
      }),
      signal: AbortSignal.timeout(backendTimeout * 1000),
    });

    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      const msg = (body as { error?: { message?: string } }).error?.message ?? response.statusText;
      exitError(2, `Backend error: ${msg}`);
    }

    const result = await response.json() as { call_id: string; events_url: string; control_url: string };
    callId = result.call_id;
    eventsUrl = result.events_url;
    controlUrl = result.control_url;
  } catch (err) {
    if (err instanceof Error && err.name === 'TimeoutError') {
      exitError(2, 'Backend request timed out');
    }
    exitError(2, `Failed to create call session: ${err instanceof Error ? err.message : String(err)}`);
  }

  // --- Create artifact directory ---
  const writer = new ArtifactWriter({ callId, artifactRoot, transcriptEnabled: transcript });
  await writer.initialize();

  // --- Set up renderer ---
  const renderer = new Renderer({ callId, destination, from, captionMode });
  renderer.printHeader();
  renderer.printControls();

  // --- Subscribe to SSE event stream ---
  const es = new EventSource(new URL(eventsUrl, baseUrl).href, {
    headers: { 'X-Api-Key': apiKey },
  });

  let exitCode = 0;
  let didCleanup = false;
  let intentionalClose = false;

  const cleanup = async (hangup: boolean) => {
    if (didCleanup) return;
    didCleanup = true;
    intentionalClose = true;
    es.close();
    if (hangup) {
      await fetch(new URL(controlUrl, baseUrl).href, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': apiKey },
        body: JSON.stringify({ action: 'hangup' }),
      }).catch(() => {});
    }
  };

  // Keyboard controls
  if (process.stdin.isTTY) {
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('data', async (key: Buffer) => {
      const k = key.toString();
      if (k === 'q' || k === 'Q') {
        await cleanup(true);
      } else if (k === 'c' || k === 'C') {
        renderer.toggleCaptions();
      } else if (k === '\u0003') { // Ctrl-C
        await cleanup(true);
        setTimeout(() => process.exit(130), 2000);
      }
    });
  }

  process.on('SIGINT', async () => {
    await cleanup(true);
    setTimeout(() => process.exit(130), 2000);
  });

  await new Promise<void>((resolve) => {
    es.onmessage = async (e) => {
      const event = JSON.parse(e.data as string) as CallEvent;
      renderer.onEvent(event);
      await writer.onEvent(event);

      if (event.type === 'call.ended') {
        await writer.writeMetadata({
          call_id: callId,
          destination,
          from,
          voice,
          state: event.state,
          end_reason: event.end_reason,
          objective: objective.trim(),
          disclosure_enabled: disclosure,
          recording_enabled: recording,
          transcript_enabled: transcript,
          greeting_timeout_seconds: greetingTimeout,
          post_turn_silence_seconds: postTurnSilence,
          duration_seconds: event.duration_seconds,
          ended_at: event.timestamp,
        });
        renderer.printCompletion(writer.callDirectory, transcript);
        exitCode = event.state === 'COMPLETED' ? 0 : 3;
        es.close();
        resolve();
      }
    };

    es.onerror = () => {
      if (!intentionalClose) {
        renderer.printError('Lost connection to backend event stream');
        exitCode = 3;
      }
      es.close();
      resolve();
    };
  });

  process.exit(exitCode);
}
