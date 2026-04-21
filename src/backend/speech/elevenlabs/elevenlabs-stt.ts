import WebSocket from 'ws';
import type { STTAdapter, TranscriptSegmentData, TranscriptionSession } from '../speech-adapter.js';

const ELEVENLABS_STT_URL =
  'wss://api.elevenlabs.io/v1/speech-to-text/realtime?audio_format=ulaw_8000&commit_strategy=vad&model_id=scribe_v2_realtime&vad_silence_threshold_secs=0.3';

export interface ElevenLabsSTTConfig {
  apiKey: string;
}

export class ElevenLabsSTT implements STTAdapter {
  constructor(
    private config: ElevenLabsSTTConfig,
    private WsClass: typeof WebSocket = WebSocket,
  ) {}

  startTranscription(
    _callId: string,
    onSegment: (segment: TranscriptSegmentData) => void,
  ): TranscriptionSession {
    const ws = new (this.WsClass as unknown as new (url: string, opts: object) => WebSocket)(
      ELEVENLABS_STT_URL,
      { headers: { 'xi-api-key': this.config.apiKey } },
    );

    const queue: Buffer[] = [];
    let isOpen = false;

    ws.on('open', () => {
      isOpen = true;
      process.stderr.write('[ElevenLabs STT] WebSocket open\n');
      for (const chunk of queue) {
        ws.send(JSON.stringify({
          message_type: 'input_audio_chunk',
          audio_base_64: chunk.toString('base64'),
        }));
      }
      queue.length = 0;
    });

    ws.on('message', (raw: unknown) => {
      process.stderr.write(`[ElevenLabs STT] message: ${String(raw).slice(0, 200)}\n`);
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }

      const type = msg['message_type'] as string;
      const text = msg['text'] as string;

      if (type === 'partial_transcript') {
        onSegment({ text, final: false, timestamp: new Date().toISOString() });
      } else if (type === 'committed_transcript') {
        onSegment({ text, final: true, timestamp: new Date().toISOString() });
      }
    });

    ws.on('close', (code, reason) => {
      process.stderr.write(`[ElevenLabs STT] WebSocket closed: ${code} ${reason}\n`);
    });

    ws.on('error', (err) => { process.stderr.write(`[ElevenLabs STT] error: ${err.message}\n`); });

    return {
      sendAudio(chunk: Buffer): void {
        if (!isOpen) {
          queue.push(chunk);
        } else if (ws.readyState === 1) {
          ws.send(JSON.stringify({
            message_type: 'input_audio_chunk',
            audio_base_64: chunk.toString('base64'),
          }));
        }
        // silently drop if closing/closed
      },
      close(): void {
        ws.close();
      },
    };
  }
}
