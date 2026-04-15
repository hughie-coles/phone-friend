// src/backend/telephony/twilio/twilio-adapter.ts
import twilio from 'twilio';
import type { FastifyInstance } from 'fastify';
import type { SocketStream } from '@fastify/websocket';
import type {
  TelephonyAdapter,
  OutboundCallParams,
  TelephonyCallEvent,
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
}

export class TwilioAdapter implements TelephonyAdapter {
  private client: ReturnType<typeof twilio>;
  private activeCalls = new Map<string, ActiveCall>();

  constructor(private config: TwilioAdapterConfig) {
    this.client = twilio(config.accountSid, config.authToken);
  }

  registerRoutes(fastify: FastifyInstance): void {
    // 1. TwiML
    fastify.get('/telephony/twilio/twiml/:callId', async (request, reply) => {
      const { callId } = request.params as { callId: string };
      const wsUrl = `${this.config.publicBaseUrl.replace(/^https?/, 'wss')}/telephony/twilio/media/${callId}`;
      const twiml = `<?xml version="1.0" encoding="UTF-8"?><Response><Connect><Stream url="${wsUrl}"/></Connect></Response>`;
      return reply.type('text/xml').send(twiml);
    });

    // 2. Status callback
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
            activeCall.ws = undefined;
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
    for (const call of this.activeCalls.values()) {
      if (call.providerCallId === providerCallId && call.ws) {
        const payload = chunk.toString('base64');
        call.ws.send(JSON.stringify({ event: 'media', media: { payload } }));
        break;
      }
    }
  }
}
