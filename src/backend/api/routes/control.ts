// src/backend/api/routes/control.ts
import type { FastifyInstance } from 'fastify';
import type { SessionRegistry } from '../../calls/session-registry.js';
import type { PublisherRegistry } from '../../events/event-publisher.js';
import type { TelephonyAdapter } from '../../telephony/telephony-adapter.js';

export interface ControlRouteOptions {
  sessions: SessionRegistry;
  publishers: PublisherRegistry;
  telephony: TelephonyAdapter;
}

export async function controlRoute(fastify: FastifyInstance, opts: ControlRouteOptions) {
  fastify.post('/v1/calls/:callId/control', async (request, reply) => {
    const { callId } = request.params as { callId: string };
    const session = opts.sessions.get(callId);

    if (!session) {
      return reply.status(404).send({ error: { code: 'not_found', message: 'Call not found' } });
    }

    if (session.isTerminal()) {
      return reply.status(409).send({ error: { code: 'conflict', message: 'Call is already terminal' } });
    }

    const body = request.body as { action?: string; value?: unknown } | null;
    if (!body || typeof body.action !== 'string') {
      return reply.status(400).send({ error: { code: 'invalid_request', message: 'Missing required field: action' } });
    }

    if (body.action === 'hangup') {
      if (session.providerCallId) {
        await opts.telephony.hangup(session.providerCallId);
      }
      session.transitionTo('COMPLETED', 'operator_hangup');
      opts.publishers.get(callId)?.publish({
        type: 'call.ended',
        call_id: callId,
        timestamp: new Date().toISOString(),
        state: 'COMPLETED',
        end_reason: 'operator_hangup',
        duration_seconds: session.durationSeconds(),
      });
      return reply.status(202).send({ accepted: true });
    }

    if (body.action === 'captions') {
      return reply.status(202).send({ accepted: true });
    }

    return reply.status(400).send({ error: { code: 'invalid_action', message: `Unknown action: ${body.action}` } });
  });
}
