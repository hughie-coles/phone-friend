import type { TelephonyAdapter, OutboundCallParams, IncomingCallHandler } from '../../src/backend/telephony/telephony-adapter.js';

export class MockTelephonyAdapter implements TelephonyAdapter {
  calls: OutboundCallParams[] = [];
  hangupCalls: string[] = [];
  sentAudio: Buffer[] = [];
  failNextCall = false;
  /** ms delays for simulated events */
  ringingDelayMs = 5;
  answeredDelayMs = 20;

  async createCall(params: OutboundCallParams): Promise<{ providerCallId: string }> {
    if (this.failNextCall) {
      this.failNextCall = false;
      throw new Error('Mock telephony failure');
    }
    this.calls.push(params);
    const providerCallId = `MOCK_${params.callId}`;

    // Simulate telephony lifecycle
    setTimeout(() => params.onEvent({ type: 'ringing' }), this.ringingDelayMs);
    setTimeout(() => params.onEvent({ type: 'answered' }), this.answeredDelayMs);

    return { providerCallId };
  }

  async hangup(providerCallId: string): Promise<void> {
    this.hangupCalls.push(providerCallId);
  }

  sendAudio(_providerCallId: string, chunk: Buffer): void {
    this.sentAudio.push(chunk);
  }

  clearAudio(_providerCallId: string): void {
    // no-op in mock
  }

  setIncomingCallHandler(_handler: IncomingCallHandler): void {
    // no-op in mock
  }
}
