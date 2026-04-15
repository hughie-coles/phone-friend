import type { SpeechAdapter, TranscriptSegmentData, TranscriptionSession } from '../../src/backend/speech/speech-adapter.js';

export class MockSpeechAdapter implements SpeechAdapter {
  private scriptedTranscripts: string[] = [];

  queueTranscript(text: string): void {
    this.scriptedTranscripts.push(text);
  }

  startTranscription(
    _callId: string,
    onSegment: (segment: TranscriptSegmentData) => void,
  ): TranscriptionSession {
    const adapter = this;
    return {
      sendAudio(chunk: Buffer): void {
        if (chunk.length > 0 && adapter.scriptedTranscripts.length > 0) {
          const text = adapter.scriptedTranscripts.shift()!;
          onSegment({ text, final: true, timestamp: new Date().toISOString() });
        }
      },
      close() {},
    };
  }

  async *synthesize(_text: string, _voiceId: string): AsyncGenerator<Buffer> {
    yield Buffer.from('mock-audio');
  }
}
