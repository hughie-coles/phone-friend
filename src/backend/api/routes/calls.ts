// src/backend/api/routes/calls.ts
import type { FastifyInstance } from 'fastify';
import { callRequestSchema } from '../validation/call-request.js';
import { CallSession } from '../../calls/call-session.js';
import type { SessionRegistry } from '../../calls/session-registry.js';
import type { PublisherRegistry } from '../../events/event-publisher.js';
import type { PolicyEngine } from '../../policy/policy-engine.js';
import type { TelephonyAdapter } from '../../telephony/telephony-adapter.js';
import type { SpeechAdapter } from '../../speech/speech-adapter.js';
import type { ConversationRuntime } from '../../runtime/conversation-runtime.js';
import { MediaRuntime } from '../../media/media-runtime.js';
import type { CaptionMode, EndReason } from '../../../shared/schema/events.js';

export interface InboundCallConfig {
  objective: string;
  voice: string;
  prompt?: string;
  disclosure: boolean;
  transcript: boolean;
  maxDurationSeconds: number;
  greetingTimeoutSeconds: number;
  postTurnSilenceSeconds: number;
  captionMode: CaptionMode;
}

export interface CallsRouteOptions {
  sessions: SessionRegistry;
  publishers: PublisherRegistry;
  policy: PolicyEngine;
  telephony: TelephonyAdapter;
  speech: SpeechAdapter;
  runtime: ConversationRuntime;
  backendBaseUrl: string;
  /** When set, inbound calls to the Twilio number are answered by the agent. */
  inbound?: InboundCallConfig;
}

export async function callsRoute(fastify: FastifyInstance, opts: CallsRouteOptions) {
  fastify.post('/v1/calls', async (request, reply) => {
    const body = callRequestSchema.safeParse(request.body);
    if (!body.success) {
      const issue = body.error.issues[0];
      return reply.status(400).send({
        error: { code: 'invalid_request', message: issue?.message ?? 'Invalid request', field: issue?.path.join('.') },
      });
    }

    const data = body.data;

    const allowlistResult = opts.policy.checkAllowlist(data.destination);
    if (!allowlistResult.allowed) {
      return reply.status(403).send({
        error: { code: 'policy_blocked', message: allowlistResult.error },
      });
    }

    const recordingResult = opts.policy.checkRecording(data.recording);
    if (!recordingResult.allowed) {
      return reply.status(403).send({
        error: { code: 'policy_blocked', message: recordingResult.error },
      });
    }

    const session = new CallSession({
      destination: data.destination,
      from: data.from,
      voice: data.voice,
      objective: data.objective,
      prompt: data.prompt,
      disclosure: data.disclosure,
      transcript: data.transcript,
      recording: data.recording,
      maxDurationSeconds: data.max_duration_seconds,
      greetingTimeoutSeconds: data.greeting_timeout_seconds,
      postTurnSilenceSeconds: data.post_turn_silence_seconds,
      captionMode: data.caption_mode as CaptionMode,
    });

    opts.sessions.add(session);
    const publisher = opts.publishers.create(session.callId);

    setImmediate(async () => {
      let mediaRuntime: MediaRuntime | undefined;
      // providerCallIdRef is set below after createCall resolves.
      // The sendAudio closure captures this ref — callers (TTS synthesis) only
      // reach sendAudio after a full generation cycle, which is always after
      // createCall has returned and set this value. TelephonyAdapter implementations
      // must not call onEvent synchronously within createCall.
      let providerCallIdRef = '';

      try {
        session.transitionTo('DIALING');
        publisher.publish({
          type: 'call.state_changed',
          call_id: session.callId,
          timestamp: new Date().toISOString(),
          state: 'DIALING',
          previous_state: 'VALIDATING',
        });

        const { providerCallId } = await opts.telephony.createCall({
          callId: session.callId,
          destination: session.config.destination,
          from: session.config.from,
          maxDurationSeconds: session.config.maxDurationSeconds,
          backendWebhookBaseUrl: opts.backendBaseUrl,
          onEvent: (event) => {
            if (session.isTerminal()) return;

            if (event.type === 'ringing') {
              session.transitionTo('RINGING');
              publisher.publish({
                type: 'call.state_changed',
                call_id: session.callId,
                timestamp: new Date().toISOString(),
                state: 'RINGING',
                previous_state: 'DIALING',
              });
            }

            if (event.type === 'answered') {
              session.transitionTo('ANSWERED');
              publisher.publish({
                type: 'call.state_changed',
                call_id: session.callId,
                timestamp: new Date().toISOString(),
                state: 'ANSWERED',
                previous_state: 'RINGING',
              });

              mediaRuntime = new MediaRuntime({
                session,
                speechAdapter: opts.speech,
                conversationRuntime: opts.runtime,
                publisher,
                onCallEnd: (endReason) => {
                  if (session.isTerminal()) return;
                  const isFail = endReason === 'media_error' || endReason === 'provider_error';
                  session.transitionTo(isFail ? 'FAILED' : 'COMPLETED', endReason as EndReason);
                  publisher.publish({
                    type: 'call.ended',
                    call_id: session.callId,
                    timestamp: new Date().toISOString(),
                    state: isFail ? 'FAILED' : 'COMPLETED',
                    end_reason: endReason as EndReason,
                    duration_seconds: session.durationSeconds(),
                  });
                },
                sendAudio: (chunk) => {
                  opts.telephony.sendAudio(providerCallIdRef, chunk);
                },
                clearAudio: () => {
                  opts.telephony.clearAudio(providerCallIdRef);
                },
              });

              mediaRuntime.startTranscription();
              mediaRuntime.start();
            }

            if (event.type === 'audio_chunk' && mediaRuntime) {
              mediaRuntime.receiveAudio(event.chunk);
            }

            if (
              event.type === 'busy' ||
              event.type === 'no_answer' ||
              event.type === 'failed' ||
              event.type === 'completed'
            ) {
              const endReason: EndReason =
                event.type === 'busy' ? 'busy'
                : event.type === 'no_answer' ? 'no_answer'
                : event.type === 'completed' ? 'remote_hangup'
                : 'provider_error';
              const isFail = event.type === 'busy' || event.type === 'no_answer' || event.type === 'failed';
              if (!session.isTerminal()) {
                session.transitionTo(isFail ? 'FAILED' : 'COMPLETED', endReason);
                publisher.publish({
                  type: 'call.ended',
                  call_id: session.callId,
                  timestamp: new Date().toISOString(),
                  state: isFail ? 'FAILED' : 'COMPLETED',
                  end_reason: endReason,
                  duration_seconds: session.durationSeconds(),
                });
              }
              mediaRuntime?.dispose();
            }
          },
        });

        providerCallIdRef = providerCallId;
        session.setProviderCallId(providerCallId);

      } catch (err) {
        if (!session.isTerminal()) {
          session.transitionTo('FAILED', 'provider_error');
          publisher.publish({
            type: 'call.ended',
            call_id: session.callId,
            timestamp: new Date().toISOString(),
            state: 'FAILED',
            end_reason: 'provider_error',
            message: err instanceof Error ? err.message : 'Unknown error',
          });
        }
      }
    });

    return reply.status(201).send({
      call_id: session.callId,
      state: 'VALIDATING',
      events_url: `/v1/calls/${session.callId}/events`,
      control_url: `/v1/calls/${session.callId}/control`,
    });
  });

  if (opts.inbound) {
    opts.telephony.setIncomingCallHandler?.((params) => {
      const cfg = opts.inbound!;
      const session = new CallSession({
        destination: params.callerNumber,
        from: params.receivingNumber,
        objective: cfg.objective,
        voice: cfg.voice,
        prompt: cfg.prompt,
        disclosure: cfg.disclosure,
        transcript: cfg.transcript,
        recording: false,
        maxDurationSeconds: cfg.maxDurationSeconds,
        greetingTimeoutSeconds: cfg.greetingTimeoutSeconds,
        postTurnSilenceSeconds: cfg.postTurnSilenceSeconds,
        captionMode: cfg.captionMode,
      }, params.callId);

      opts.sessions.add(session);
      const publisher = opts.publishers.create(session.callId);
      session.setProviderCallId(params.providerCallId);

      let mediaRuntime: MediaRuntime | undefined;

      return {
        onEvent: (event) => {
          if (session.isTerminal()) return;

          if (event.type === 'answered') {
            session.transitionTo('ANSWERED');
            publisher.publish({
              type: 'call.state_changed',
              call_id: session.callId,
              timestamp: new Date().toISOString(),
              state: 'ANSWERED',
              previous_state: 'VALIDATING',
            });

            mediaRuntime = new MediaRuntime({
              session,
              speechAdapter: opts.speech,
              conversationRuntime: opts.runtime,
              publisher,
              onCallEnd: (endReason) => {
                if (session.isTerminal()) return;
                const isFail = endReason === 'media_error' || endReason === 'provider_error';
                session.transitionTo(isFail ? 'FAILED' : 'COMPLETED', endReason as EndReason);
                publisher.publish({
                  type: 'call.ended',
                  call_id: session.callId,
                  timestamp: new Date().toISOString(),
                  state: isFail ? 'FAILED' : 'COMPLETED',
                  end_reason: endReason as EndReason,
                  duration_seconds: session.durationSeconds(),
                });
              },
              sendAudio: (chunk) => opts.telephony.sendAudio(params.providerCallId, chunk),
              clearAudio: () => opts.telephony.clearAudio(params.providerCallId),
            });

            mediaRuntime.startTranscription();
            mediaRuntime.start();
          }

          if (event.type === 'audio_chunk' && mediaRuntime) {
            mediaRuntime.receiveAudio(event.chunk);
          }

          if (event.type === 'completed' || event.type === 'failed') {
            const endReason: EndReason = event.type === 'completed' ? 'remote_hangup' : 'provider_error';
            if (!session.isTerminal()) {
              const isFail = event.type === 'failed';
              session.transitionTo(isFail ? 'FAILED' : 'COMPLETED', endReason);
              publisher.publish({
                type: 'call.ended',
                call_id: session.callId,
                timestamp: new Date().toISOString(),
                state: isFail ? 'FAILED' : 'COMPLETED',
                end_reason: endReason,
                duration_seconds: session.durationSeconds(),
              });
            }
            mediaRuntime?.dispose();
          }
        },
      };
    });
  }
}
