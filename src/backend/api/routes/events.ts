// src/backend/api/routes/events.ts
import type { FastifyInstance } from 'fastify';
import type { SessionRegistry } from '../../calls/session-registry.js';
import type { PublisherRegistry } from '../../events/event-publisher.js';
import type { CallEvent } from '../../../shared/schema/events.js';

export interface EventsRouteOptions {
  sessions: SessionRegistry;
  publishers: PublisherRegistry;
}

export async function eventsRoute(fastify: FastifyInstance, opts: EventsRouteOptions) {
  fastify.get('/v1/calls/:callId/events', async (request, reply) => {
    const { callId } = request.params as { callId: string };

    if (!opts.sessions.has(callId)) {
      return reply.status(404).send({ error: { code: 'not_found', message: 'Call not found' } });
    }

    const publisher = opts.publishers.get(callId);
    if (!publisher) {
      return reply.status(404).send({ error: { code: 'not_found', message: 'Call not found' } });
    }

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const unsub = publisher.subscribe((event: CallEvent) => {
      reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
      if (event.type === 'call.ended') {
        unsub();
        reply.raw.end();
      }
    });

    const heartbeat = setInterval(() => {
      if (!reply.raw.destroyed) {
        reply.raw.write(`: heartbeat\n\n`);
      }
    }, 15_000);

    request.socket.on('close', () => {
      clearInterval(heartbeat);
      unsub();
    });

    await new Promise<void>((resolve) => {
      reply.raw.on('close', resolve);
      reply.raw.on('finish', resolve);
    });
  });
}
