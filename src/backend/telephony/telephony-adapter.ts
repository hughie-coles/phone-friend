export interface OutboundCallParams {
  callId: string;
  destination: string;
  from: string;
  maxDurationSeconds: number;
  backendWebhookBaseUrl: string;
  /** Backend calls this when telephony state changes */
  onEvent: (event: TelephonyCallEvent) => void;
}

export type TelephonyCallEvent =
  | { type: 'ringing' }
  | { type: 'answered' }
  | { type: 'busy' }
  | { type: 'no_answer' }
  | { type: 'completed' }
  | { type: 'failed'; message?: string }
  | { type: 'audio_chunk'; chunk: Buffer };

export interface TelephonyAdapter {
  createCall(params: OutboundCallParams): Promise<{ providerCallId: string }>;
  hangup(providerCallId: string): Promise<void>;
  sendAudio(providerCallId: string, chunk: Buffer): void;
}
