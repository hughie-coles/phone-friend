// tests/unit/speechmatics-stt.test.ts
import { describe, it, expect, vi } from 'vitest';
import EventEmitter from 'node:events';
import { SpeechmaticsSTT } from '../../src/backend/speech/speechmatics/speechmatics-stt.js';

class MockWebSocket extends EventEmitter {
  readyState = 1;
  url: string;
  opts: object;
  sentMessages: unknown[] = [];

  constructor(url: string, opts: object) {
    super();
    this.url = url;
    this.opts = opts;
  }

  send(data: unknown): void {
    this.sentMessages.push(data);
  }

  close(): void {
    this.emit('close', 1000, '');
  }
}

const makeSTT = () => {
  const wsMock = new MockWebSocket('', {});
  const WsClass = vi.fn().mockReturnValue(wsMock) as unknown as typeof import('ws').default;
  const stt = new SpeechmaticsSTT({ apiKey: 'test-key' }, WsClass);
  return { stt, wsMock, WsClass };
};

describe('SpeechmaticsSTT', () => {
  it('connects to the EU endpoint with Authorization header by default', () => {
    const { WsClass } = makeSTT();
    const stt = new SpeechmaticsSTT({ apiKey: 'my-key' }, WsClass);
    stt.startTranscription('call-1', vi.fn());
    expect(WsClass).toHaveBeenCalledWith(
      'wss://eu.rt.speechmatics.com/v2/',
      expect.objectContaining({ headers: { Authorization: 'Bearer my-key' } }),
    );
  });

  it('accepts a custom endpoint', () => {
    const { WsClass } = makeSTT();
    const stt = new SpeechmaticsSTT(
      { apiKey: 'key', endpoint: 'wss://us.rt.speechmatics.com/v2/' },
      WsClass,
    );
    stt.startTranscription('call-1', vi.fn());
    expect(WsClass).toHaveBeenCalledWith(
      'wss://us.rt.speechmatics.com/v2/',
      expect.anything(),
    );
  });

  it('sends StartRecognition after WebSocket open', () => {
    const { stt, wsMock, WsClass } = makeSTT();
    stt.startTranscription('call-1', vi.fn());
    wsMock.emit('open');
    const startMsg = wsMock.sentMessages.find(
      m => typeof m === 'string' && JSON.parse(m as string).message === 'StartRecognition',
    );
    expect(startMsg).toBeDefined();
    const parsed = JSON.parse(startMsg as string);
    expect(parsed.audio_format).toEqual({ type: 'raw', encoding: 'mulaw', sample_rate: 8000 });
    expect(parsed.transcription_config.enable_partials).toBe(true);
  });

  it('queues audio before RecognitionStarted and flushes after', () => {
    const { stt, wsMock } = makeSTT();
    const session = stt.startTranscription('call-1', vi.fn());
    wsMock.emit('open');

    const chunk = Buffer.from([0x01, 0x02]);
    session.sendAudio(chunk);
    // Not ready yet — shouldn't have sent the audio buffer
    const binaryBefore = wsMock.sentMessages.filter(m => Buffer.isBuffer(m));
    expect(binaryBefore).toHaveLength(0);

    wsMock.emit('message', JSON.stringify({ message: 'RecognitionStarted', id: 'abc' }));
    const binaryAfter = wsMock.sentMessages.filter(m => Buffer.isBuffer(m));
    expect(binaryAfter).toHaveLength(1);
    expect(binaryAfter[0]).toEqual(chunk);
  });

  it('sends audio as raw binary once ready', () => {
    const { stt, wsMock } = makeSTT();
    const session = stt.startTranscription('call-1', vi.fn());
    wsMock.emit('open');
    wsMock.emit('message', JSON.stringify({ message: 'RecognitionStarted', id: 'abc' }));

    const chunk = Buffer.from([0xAA, 0xBB]);
    session.sendAudio(chunk);
    const binary = wsMock.sentMessages.filter(m => Buffer.isBuffer(m));
    expect(binary).toHaveLength(1);
    expect(binary[0]).toEqual(chunk);
  });

  it('fires onSegment with final=false for AddPartialTranscript', () => {
    const { stt, wsMock } = makeSTT();
    const onSegment = vi.fn();
    stt.startTranscription('call-1', onSegment);
    wsMock.emit('open');
    wsMock.emit('message', JSON.stringify({ message: 'RecognitionStarted', id: 'x' }));

    wsMock.emit('message', JSON.stringify({
      message: 'AddPartialTranscript',
      metadata: { transcript: 'hello', start_time: 0, end_time: 0.5 },
      results: [],
    }));

    expect(onSegment).toHaveBeenCalledWith(expect.objectContaining({
      text: 'hello',
      final: false,
    }));
  });

  it('accumulates AddTranscript and fires final=true on EndOfUtterance', () => {
    const { stt, wsMock } = makeSTT();
    const onSegment = vi.fn();
    stt.startTranscription('call-1', onSegment);
    wsMock.emit('open');
    wsMock.emit('message', JSON.stringify({ message: 'RecognitionStarted', id: 'x' }));

    wsMock.emit('message', JSON.stringify({
      message: 'AddTranscript',
      metadata: { transcript: 'Hello there.', start_time: 0, end_time: 1 },
      results: [],
    }));
    // No final callback yet
    expect(onSegment).not.toHaveBeenCalledWith(expect.objectContaining({ final: true }));

    wsMock.emit('message', JSON.stringify({
      message: 'EndOfUtterance',
      metadata: { start_time: 1, end_time: 1 },
    }));
    expect(onSegment).toHaveBeenCalledWith(expect.objectContaining({
      text: 'Hello there.',
      final: true,
    }));
  });

  it('resets accumulated transcript after EndOfUtterance', () => {
    const { stt, wsMock } = makeSTT();
    const onSegment = vi.fn();
    stt.startTranscription('call-1', onSegment);
    wsMock.emit('open');
    wsMock.emit('message', JSON.stringify({ message: 'RecognitionStarted', id: 'x' }));

    wsMock.emit('message', JSON.stringify({ message: 'AddTranscript', metadata: { transcript: 'First.' }, results: [] }));
    wsMock.emit('message', JSON.stringify({ message: 'EndOfUtterance', metadata: { start_time: 1, end_time: 1 } }));
    wsMock.emit('message', JSON.stringify({ message: 'AddTranscript', metadata: { transcript: 'Second.' }, results: [] }));
    wsMock.emit('message', JSON.stringify({ message: 'EndOfUtterance', metadata: { start_time: 2, end_time: 2 } }));

    const finalCalls = onSegment.mock.calls.filter(([s]) => s.final === true);
    expect(finalCalls).toHaveLength(2);
    expect(finalCalls[0][0].text).toBe('First.');
    expect(finalCalls[1][0].text).toBe('Second.');
  });

  it('sends EndOfStream with correct seq_no on close()', () => {
    const { stt, wsMock } = makeSTT();
    const session = stt.startTranscription('call-1', vi.fn());
    wsMock.emit('open');
    wsMock.emit('message', JSON.stringify({ message: 'RecognitionStarted', id: 'x' }));

    session.sendAudio(Buffer.from([0x01]));
    session.sendAudio(Buffer.from([0x02]));
    session.close();

    const endMsg = wsMock.sentMessages.find(
      m => typeof m === 'string' && JSON.parse(m as string).message === 'EndOfStream',
    );
    expect(endMsg).toBeDefined();
    expect(JSON.parse(endMsg as string).last_seq_no).toBe(2);
  });
});
