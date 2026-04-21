// src/backend/speech/speech-adapter.ts
export interface TranscriptSegmentData {
  text: string;
  final: boolean;
  timestamp: string;
}

export interface TranscriptionSession {
  sendAudio(chunk: Buffer): void;
  close(): void;
}

export interface TTSAdapter {
  synthesize(text: string, voiceId: string): AsyncGenerator<Buffer>;
}

export interface STTAdapter {
  startTranscription(
    callId: string,
    onSegment: (segment: TranscriptSegmentData) => void,
  ): TranscriptionSession;
}

export interface SpeechAdapter extends TTSAdapter, STTAdapter {}

export class CompositeSpeechAdapter implements SpeechAdapter {
  constructor(private tts: TTSAdapter, private stt: STTAdapter) {}

  synthesize(text: string, voiceId: string): AsyncGenerator<Buffer> {
    return this.tts.synthesize(text, voiceId);
  }

  startTranscription(
    callId: string,
    onSegment: (segment: TranscriptSegmentData) => void,
  ): TranscriptionSession {
    return this.stt.startTranscription(callId, onSegment);
  }
}
