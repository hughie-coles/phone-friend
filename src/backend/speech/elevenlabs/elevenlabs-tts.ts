import type { TTSAdapter } from '../speech-adapter.js';

const ELEVENLABS_BASE = 'https://api.elevenlabs.io';
const MODEL_ID = 'eleven_turbo_v2_5';

export interface ElevenLabsTTSConfig {
  apiKey: string;
}

export class ElevenLabsTTS implements TTSAdapter {
  constructor(
    private config: ElevenLabsTTSConfig,
    private fetchFn: typeof fetch = fetch,
  ) {}

  async *synthesize(text: string, voiceId: string): AsyncGenerator<Buffer> {
    const url = `${ELEVENLABS_BASE}/v1/text-to-speech/${encodeURIComponent(voiceId)}/stream?output_format=ulaw_8000`;

    const response = await this.fetchFn(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'xi-api-key': this.config.apiKey,
      },
      body: JSON.stringify({ text, model_id: MODEL_ID }),
    });

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(`ElevenLabs TTS error: ${response.status} (voice_id="${voiceId}") ${body}`);
    }

    if (!response.body) {
      throw new Error('ElevenLabs TTS: no response body');
    }

    const reader = response.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        yield Buffer.from(value);
      }
    } finally {
      reader.releaseLock();
    }
  }
}
