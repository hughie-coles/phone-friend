export interface TranscriptSegmentData {
  text: string;
  final: boolean;
  timestamp: string;
}

export interface TranscriptionSession {
  sendAudio(chunk: Buffer): void;
  close(): void;
}

export interface SpeechAdapter {
  startTranscription(
    callId: string,
    onSegment: (segment: TranscriptSegmentData) => void,
  ): TranscriptionSession;
  synthesize(text: string, voiceId: string): AsyncGenerator<Buffer>;
}
