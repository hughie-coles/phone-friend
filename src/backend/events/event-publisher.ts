import type { CallEvent } from '../../shared/schema/events.js';

type EventListener = (event: CallEvent) => void;

export class EventPublisher {
  private listeners = new Set<EventListener>();
  private history: CallEvent[] = [];

  subscribe(listener: EventListener): () => void {
    // Replay buffered events so late subscribers see the full history.
    for (const event of this.history) {
      try { listener(event); } catch { /* ignore */ }
    }
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  publish(event: CallEvent): void {
    this.history.push(event);
    for (const listener of this.listeners) {
      try { listener(event); } catch { /* listener errors must not crash publisher */ }
    }
  }

  close(): void {
    this.listeners.clear();
    this.history = [];
  }
}

export class PublisherRegistry {
  private publishers = new Map<string, EventPublisher>();

  create(callId: string): EventPublisher {
    const pub = new EventPublisher();
    this.publishers.set(callId, pub);
    return pub;
  }

  get(callId: string): EventPublisher | undefined {
    return this.publishers.get(callId);
  }

  delete(callId: string): void {
    this.publishers.get(callId)?.close();
    this.publishers.delete(callId);
  }
}
