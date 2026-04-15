import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ElevenLabsTTS } from '../../src/backend/speech/elevenlabs/elevenlabs-tts.js';

function makeStreamResponse(chunks: Buffer[]): Response {
  let i = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (i < chunks.length) {
        controller.enqueue(chunks[i++]);
      } else {
        controller.close();
      }
    },
  });
  return new Response(stream, { status: 200 });
}

describe('ElevenLabsTTS', () => {
  let tts: ElevenLabsTTS;
  const fetchMock = vi.fn();

  beforeEach(() => {
    tts = new ElevenLabsTTS({ apiKey: 'test-key' }, fetchMock as typeof fetch);
    fetchMock.mockReset();
  });

  it('calls correct URL with xi-api-key header', async () => {
    fetchMock.mockResolvedValueOnce(makeStreamResponse([Buffer.from([0x01, 0x02])]));

    const chunks: Buffer[] = [];
    for await (const chunk of tts.synthesize('Hello', 'alloy')) {
      chunks.push(chunk);
    }

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/v1/text-to-speech/alloy/stream');
    expect(url).toContain('output_format=ulaw_8000');
    expect((init.headers as Record<string, string>)['xi-api-key']).toBe('test-key');
  });

  it('yields audio chunks from streaming response', async () => {
    const data = [Buffer.from([0x01]), Buffer.from([0x02, 0x03])];
    fetchMock.mockResolvedValueOnce(makeStreamResponse(data));

    const chunks: Buffer[] = [];
    for await (const chunk of tts.synthesize('Hello', 'alloy')) {
      chunks.push(chunk);
    }

    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toEqual(Buffer.from([0x01]));
    expect(chunks[1]).toEqual(Buffer.from([0x02, 0x03]));
  });

  it('throws on non-200 response', async () => {
    fetchMock.mockResolvedValueOnce(new Response('Unauthorized', { status: 401 }));

    await expect(async () => {
      for await (const _ of tts.synthesize('Hello', 'alloy')) { /* drain */ }
    }).rejects.toThrow('ElevenLabs TTS error: 401');
  });

  it('includes model_id in request body', async () => {
    fetchMock.mockResolvedValueOnce(makeStreamResponse([Buffer.from([0x00])]));

    for await (const _ of tts.synthesize('Test', 'voice123')) { /* drain */ }

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body.model_id).toBe('eleven_turbo_v2_5');
    expect(body.text).toBe('Test');
  });
});
