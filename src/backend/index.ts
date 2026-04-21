// src/backend/index.ts
import 'dotenv/config';
import Fastify from 'fastify';
import { SessionRegistry } from './calls/session-registry.js';
import { PublisherRegistry } from './events/event-publisher.js';
import { PolicyEngine } from './policy/policy-engine.js';
import { callsRoute, type InboundCallConfig } from './api/routes/calls.js';
import { eventsRoute } from './api/routes/events.js';
import { controlRoute } from './api/routes/control.js';
import { createRuntime } from './runtime/create-runtime.js';
import type { TelephonyAdapter } from './telephony/telephony-adapter.js';
import type { SpeechAdapter } from './speech/speech-adapter.js';
import { DEFAULTS } from '../shared/constants/defaults.js';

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
    const sttProvider = process.env.STT_PROVIDER ?? 'elevenlabs';

    const { TwilioAdapter } = await import('./telephony/twilio/twilio-adapter.js');

    // @fastify/websocket required for Twilio media stream WebSocket route
    const fastifyWebsocket = (await import('@fastify/websocket')).default;
    await fastify.register(fastifyWebsocket);

    const twilio = new TwilioAdapter({ accountSid, authToken, publicBaseUrl });
    twilio.registerRoutes(fastify);
    telephony = twilio;

    if (sttProvider === 'speechmatics') {
      const speechmaticsApiKey = requireEnv('SPEECHMATICS_API_KEY');
      const { ElevenLabsTTS } = await import('./speech/elevenlabs/elevenlabs-tts.js');
      const { SpeechmaticsSTT } = await import('./speech/speechmatics/speechmatics-stt.js');
      const { CompositeSpeechAdapter } = await import('./speech/speech-adapter.js');
      speech = new CompositeSpeechAdapter(
        new ElevenLabsTTS({ apiKey: elevenLabsApiKey }),
        new SpeechmaticsSTT({
          apiKey: speechmaticsApiKey,
          endpoint: process.env.SPEECHMATICS_ENDPOINT,
        }),
      );
    } else {
      const { ElevenLabsSpeechAdapter } = await import('./speech/elevenlabs/elevenlabs-speech-adapter.js');
      speech = new ElevenLabsSpeechAdapter({ apiKey: elevenLabsApiKey });
    }
  }

  const runtime = createRuntime();
  const backendBaseUrl = process.env.PHONE_FRIEND_BACKEND_BASE_URL ?? 'http://localhost:3000';

  const inboundObjective = process.env.PHONE_FRIEND_DEFAULT_OBJECTIVE ?? '';
  const inbound: InboundCallConfig | undefined = inboundObjective ? {
    objective: inboundObjective,
    voice: process.env.PHONE_FRIEND_DEFAULT_VOICE ?? DEFAULTS.voice,
    disclosure: process.env.PHONE_FRIEND_DISCLOSURE_DEFAULT === 'on',
    transcript: true,
    maxDurationSeconds: DEFAULTS.maxDurationSeconds,
    greetingTimeoutSeconds: DEFAULTS.greetingTimeoutSeconds,
    postTurnSilenceSeconds: DEFAULTS.postTurnSilenceSeconds,
    captionMode: DEFAULTS.captionMode,
  } : undefined;

  await fastify.register(callsRoute, { sessions, publishers, policy, telephony, speech, runtime, backendBaseUrl, inbound });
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
