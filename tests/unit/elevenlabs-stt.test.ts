import { describe, it, expect, vi } from 'vitest';
import { ElevenLabsSTT } from '../../src/backend/speech/elevenlabs/elevenlabs-stt.js';
import { EventEmitter } from 'node:events';

function makeWsMock() {
  const emitter = new EventEmitter();
  const ws = {
    send: vi.fn(),
    close: vi.fn(),
    on: emitter.on.bind(emitter),
    once: emitter.once.bind(emitter),
    emit: emitter.emit.bind(emitter),
    readyState: 1,
    OPEN: 1,
  };
  return ws;
}

describe('ElevenLabsSTT', () => {
  it('connects to correct URL with xi-api-key header', () => {
    const wsMock = makeWsMock();
    const WsConstructor = vi.fn(() => wsMock);

    const stt = new ElevenLabsSTT(
      { apiKey: 'test-key' },
      WsConstructor as unknown as typeof import('ws').WebSocket,
    );
    stt.startTranscription('call_123', () => {});

    expect(WsConstructor).toHaveBeenCalledWith(
      expect.stringContaining('/v1/speech-to-text/realtime'),
      expect.objectContaining({ headers: { 'xi-api-key': 'test-key' } }),
    );
    const url = WsConstructor.mock.calls[0][0] as string;
    expect(url).toContain('audio_format=ulaw_8000');
    expect(url).toContain('commit_strategy=vad');
    expect(url).toContain('model_id=scribe_v1');
  });

  it('sends audio as base64 input_audio_chunk', () => {
    const wsMock = makeWsMock();
    const WsConstructor = vi.fn(() => wsMock);
    const stt = new ElevenLabsSTT({ apiKey: 'k' }, WsConstructor as unknown as typeof import('ws').WebSocket);

    const session = stt.startTranscription('call_1', () => {});
    wsMock.emit('open');

    const chunk = Buffer.from([0x01, 0x02, 0x03]);
    session.sendAudio(chunk);

    expect(wsMock.send).toHaveBeenCalledWith(
      JSON.stringify({ message_type: 'input_audio_chunk', audio_base_64: chunk.toString('base64') }),
    );
  });

  it('queues audio before open and flushes on open', () => {
    const wsMock = makeWsMock();
    const WsConstructor = vi.fn(() => wsMock);
    const stt = new ElevenLabsSTT({ apiKey: 'k' }, WsConstructor as unknown as typeof import('ws').WebSocket);

    const session = stt.startTranscription('call_1', () => {});
    const chunk = Buffer.from([0xAA]);
    session.sendAudio(chunk);

    expect(wsMock.send).not.toHaveBeenCalled();
    wsMock.emit('open');
    expect(wsMock.send).toHaveBeenCalledTimes(1);
  });

  it('fires onSegment with final=false for partial_transcript', () => {
    const wsMock = makeWsMock();
    const WsConstructor = vi.fn(() => wsMock);
    const stt = new ElevenLabsSTT({ apiKey: 'k' }, WsConstructor as unknown as typeof import('ws').WebSocket);

    const onSegment = vi.fn();
    stt.startTranscription('call_1', onSegment);
    wsMock.emit('open');
    wsMock.emit('message', JSON.stringify({ type: 'partial_transcript', text: 'Hel' }));

    expect(onSegment).toHaveBeenCalledWith(expect.objectContaining({ text: 'Hel', final: false }));
  });

  it('fires onSegment with final=true for committed_transcript', () => {
    const wsMock = makeWsMock();
    const WsConstructor = vi.fn(() => wsMock);
    const stt = new ElevenLabsSTT({ apiKey: 'k' }, WsConstructor as unknown as typeof import('ws').WebSocket);

    const onSegment = vi.fn();
    stt.startTranscription('call_1', onSegment);
    wsMock.emit('open');
    wsMock.emit('message', JSON.stringify({ type: 'committed_transcript', text: 'Hello there.' }));

    expect(onSegment).toHaveBeenCalledWith(expect.objectContaining({ text: 'Hello there.', final: true }));
  });

  it('close() closes the WebSocket', () => {
    const wsMock = makeWsMock();
    const WsConstructor = vi.fn(() => wsMock);
    const stt = new ElevenLabsSTT({ apiKey: 'k' }, WsConstructor as unknown as typeof import('ws').WebSocket);

    const session = stt.startTranscription('call_1', () => {});
    session.close();
    expect(wsMock.close).toHaveBeenCalled();
  });
});
