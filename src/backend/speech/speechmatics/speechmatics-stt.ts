// src/backend/speech/speechmatics/speechmatics-stt.ts
import WebSocket from 'ws';
import type { STTAdapter, TranscriptSegmentData, TranscriptionSession } from '../speech-adapter.js';

const DEFAULT_ENDPOINT = 'wss://eu.rt.speechmatics.com/v2/';

export interface SpeechmaticsSTTConfig {
  apiKey: string;
  endpoint?: string;
}

interface SpeechmaticsMessage {
  message: string;
  metadata?: { transcript: string; start_time: number; end_time: number };
}

export class SpeechmaticsSTT implements STTAdapter {
  constructor(
    private config: SpeechmaticsSTTConfig,
    private WsClass: typeof WebSocket = WebSocket,
  ) {}

  startTranscription(
    _callId: string,
    onSegment: (segment: TranscriptSegmentData) => void,
  ): TranscriptionSession {
    const endpoint = this.config.endpoint ?? DEFAULT_ENDPOINT;
    const ws = new (this.WsClass as unknown as new (url: string, opts: object) => WebSocket)(
      endpoint,
      { headers: { Authorization: `Bearer ${this.config.apiKey}` } },
    );

    const audioQueue: Buffer[] = [];
    let ready = false;
    let seqNo = 0;
    let pendingTranscript = '';

    ws.on('open', () => {
      process.stderr.write('[Speechmatics STT] WebSocket open\n');
      ws.send(JSON.stringify({
        message: 'StartRecognition',
        transcription_config: {
          language: 'en',
          enable_partials: true,
          max_delay: 1.5,
          conversation_config: { end_of_utterance_silence_trigger: 0.7 },
        },
        audio_format: { type: 'raw', encoding: 'mulaw', sample_rate: 8000 },
      }));
    });

    ws.on('message', (raw: unknown) => {
      let msg: SpeechmaticsMessage;
      try {
        msg = JSON.parse(String(raw)) as SpeechmaticsMessage;
      } catch {
        return;
      }
      if (msg.message === 'Error') {
        process.stderr.write(`[Speechmatics STT] error: ${String(raw)}\n`);
      } else {
        process.stderr.write(`[Speechmatics STT] message: ${msg.message}\n`);
      }

      if (msg.message === 'RecognitionStarted') {
        ready = true;
        for (const chunk of audioQueue) {
          if (ws.readyState === 1) {
            ws.send(chunk);
            seqNo++;
          }
        }
        audioQueue.length = 0;
      } else if (msg.message === 'AddPartialTranscript') {
        const text = msg.metadata?.transcript ?? '';
        if (text.trim()) {
          onSegment({ text, final: false, timestamp: new Date().toISOString() });
        }
      } else if (msg.message === 'AddTranscript') {
        pendingTranscript += msg.metadata?.transcript ?? '';
      } else if (msg.message === 'EndOfUtterance') {
        const text = pendingTranscript.trim();
        pendingTranscript = '';
        if (text) {
          onSegment({ text, final: true, timestamp: new Date().toISOString() });
        }
      }
    });

    ws.on('close', (code: number, reason: Buffer) => {
      process.stderr.write(`[Speechmatics STT] WebSocket closed: ${code} ${reason}\n`);
    });

    ws.on('error', (err: Error) => {
      process.stderr.write(`[Speechmatics STT] error: ${err.message}\n`);
    });

    return {
      sendAudio(chunk: Buffer): void {
        if (!ready) {
          audioQueue.push(chunk);
        } else if (ws.readyState === 1) {
          ws.send(chunk);
          seqNo++;
        }
      },
      close(): void {
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ message: 'EndOfStream', last_seq_no: seqNo }));
        }
        ws.close();
      },
    };
  }
}
