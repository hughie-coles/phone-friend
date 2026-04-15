import type { SpeechAdapter, TranscriptSegmentData, TranscriptionSession } from '../speech-adapter.js';
import { ElevenLabsTTS } from './elevenlabs-tts.js';
import { ElevenLabsSTT } from './elevenlabs-stt.js';

export interface ElevenLabsSpeechAdapterConfig {
  apiKey: string;
}

export class ElevenLabsSpeechAdapter implements SpeechAdapter {
  private tts: ElevenLabsTTS;
  private stt: ElevenLabsSTT;

  constructor(config: ElevenLabsSpeechAdapterConfig) {
    this.tts = new ElevenLabsTTS({ apiKey: config.apiKey });
    this.stt = new ElevenLabsSTT({ apiKey: config.apiKey });
  }

  startTranscription(
    callId: string,
    onSegment: (segment: TranscriptSegmentData) => void,
  ): TranscriptionSession {
    return this.stt.startTranscription(callId, onSegment);
  }

  synthesize(text: string, voiceId: string): AsyncGenerator<Buffer> {
    return this.tts.synthesize(text, voiceId);
  }
}
