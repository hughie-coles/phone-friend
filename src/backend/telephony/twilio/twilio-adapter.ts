// src/backend/telephony/twilio/twilio-adapter.ts
import twilio from 'twilio';
import type { FastifyInstance } from 'fastify';
import type { SocketStream } from '@fastify/websocket';
import { randomUUID } from 'node:crypto';
import type {
  TelephonyAdapter,
  OutboundCallParams,
  TelephonyCallEvent,
  IncomingCallHandler,
} from '../telephony-adapter.js';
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
  ws?: SocketStream['socket'];
  streamSid?: string;
}

export class TwilioAdapter implements TelephonyAdapter {
  private client: ReturnType<typeof twilio>;
  private activeCalls = new Map<string, ActiveCall>();
  private incomingCallHandler?: IncomingCallHandler;

  constructor(private config: TwilioAdapterConfig) {
    this.client = twilio(config.accountSid, config.authToken);
  }

  setIncomingCallHandler(handler: IncomingCallHandler): void {
    this.incomingCallHandler = handler;
  }

  registerRoutes(fastify: FastifyInstance): void {
    fastify.addContentTypeParser(
      'application/x-www-form-urlencoded',
      { parseAs: 'string' },
      (_req, body, done) => {
        done(null, Object.fromEntries(new URLSearchParams(body as string)));
      },
    );

    // 1. Inbound call webhook
    fastify.post('/telephony/twilio/incoming', async (request, reply) => {
      // Validate Twilio signature to prevent unauthorized webhook invocations
      const signature = (request.headers['x-twilio-signature'] ?? '') as string;
      const webhookUrl = `${this.config.publicBaseUrl}/telephony/twilio/incoming`;
      const body = request.body as Record<string, string>;
      if (!twilio.validateRequest(this.config.authToken, signature, webhookUrl, body)) {
        return reply.status(403).send();
      }

      const providerCallId = body['CallSid'];
      const callerNumber = body['From'];
      const receivingNumber = body['To'];
      if (!providerCallId || !callerNumber || !receivingNumber) {
        return reply.status(400).send();
      }

      const callId = `call_${randomUUID().replace(/-/g, '').slice(0, 16)}`;

      const result = this.incomingCallHandler?.({
        callId,
        callerNumber,
        receivingNumber,
        providerCallId,
      }) ?? null;

      if (!result) {
        return reply.type('text/xml').send(
          `<?xml version="1.0" encoding="UTF-8"?><Response><Reject/></Response>`,
        );
      }

      this.activeCalls.set(callId, { onEvent: result.onEvent, providerCallId });

      const wsUrl = `${this.config.publicBaseUrl.replace(/^https?/, 'wss')}/telephony/twilio/media/${callId}`;
      return reply.type('text/xml').send(
        `<?xml version="1.0" encoding="UTF-8"?><Response><Connect><Stream url="${wsUrl}"/></Connect></Response>`,
      );
    });

    // 2. TwiML (outbound)
    fastify.post('/telephony/twilio/twiml/:callId', async (request, reply) => {
      const { callId } = request.params as { callId: string };
      const wsUrl = `${this.config.publicBaseUrl.replace(/^https?/, 'wss')}/telephony/twilio/media/${callId}`;
      const twiml = `<?xml version="1.0" encoding="UTF-8"?><Response><Connect><Stream url="${wsUrl}"/></Connect></Response>`;
      return reply.type('text/xml').send(twiml);
    });

    // 3. Status callback
    fastify.post('/telephony/twilio/status/:callId', async (request, reply) => {
      const { callId } = request.params as { callId: string };
      const body = request.body as Record<string, string>;
      const status = body['CallStatus'];
      const errorMessage = body['ErrorMessage'];

      const call = this.activeCalls.get(callId);
      if (!call) return reply.status(404).send();

      const event = normalizeTwilioStatus(status, errorMessage);
      // answered fires from WebSocket start frame, not status callback
      // completed fires from WebSocket stop frame, not status callback
      if (event && event.type !== 'answered' && event.type !== 'completed') {
        call.onEvent(event);
      }

      return reply.status(204).send();
    });

    // 3. Media WebSocket
    fastify.get(
      '/telephony/twilio/media/:callId',
      { websocket: true },
      (connection: SocketStream, request) => {
        const { callId } = request.params as { callId: string };
        const call = this.activeCalls.get(callId);
        if (!call) {
          connection.socket.close(4404, Buffer.from('call not found'));
          return;
        }

        call.ws = connection.socket;

        connection.socket.on('message', (raw: Buffer) => {
          let msg: Record<string, unknown>;
          try {
            msg = JSON.parse(raw.toString()) as Record<string, unknown>;
          } catch {
            return;
          }

          const event = msg['event'] as string;

          if (event === 'start') {
            call.streamSid = msg['streamSid'] as string;
            call.onEvent({ type: 'answered' });
          }

          if (event === 'media') {
            const payload = (msg['media'] as Record<string, string>)['payload'];
            const chunk = Buffer.from(payload, 'base64');
            call.onEvent({ type: 'audio_chunk', chunk });
          }

          if (event === 'stop') {
            call.onEvent({ type: 'completed' });
            this.activeCalls.delete(callId);
          }
        });

        connection.socket.on('close', () => {
          const activeCall = this.activeCalls.get(callId);
          if (activeCall?.ws === connection.socket) {
            // WebSocket closed without a stop frame (network drop) — clean up the session
            activeCall.onEvent({ type: 'completed' });
            this.activeCalls.delete(callId);
          }
        });
      },
    );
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
    for (const call of this.activeCalls.values()) {
      if (call.providerCallId === providerCallId) {
        if (!call.ws || !call.streamSid) {
          process.stderr.write(`[TwilioAdapter] sendAudio: ws=${!!call.ws} streamSid=${call.streamSid ?? 'unset'}\n`);
          break;
        }
        const payload = chunk.toString('base64');
        call.ws.send(JSON.stringify({ event: 'media', streamSid: call.streamSid, media: { payload } }));
        break;
      }
    }
  }

  clearAudio(providerCallId: string): void {
    for (const call of this.activeCalls.values()) {
      if (call.providerCallId === providerCallId) {
        if (call.ws && call.streamSid) {
          call.ws.send(JSON.stringify({ event: 'clear', streamSid: call.streamSid }));
        }
        break;
      }
    }
  }
}
