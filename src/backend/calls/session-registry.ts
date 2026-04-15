import type { CallSession } from './call-session.js';

export class SessionRegistry {
  private sessions = new Map<string, CallSession>();

  add(session: CallSession): void {
    this.sessions.set(session.callId, session);
  }

  get(callId: string): CallSession | undefined {
    return this.sessions.get(callId);
  }

  delete(callId: string): void {
    this.sessions.delete(callId);
  }

  has(callId: string): boolean {
    return this.sessions.has(callId);
  }
}
