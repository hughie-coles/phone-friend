import type { Speaker, TurnTrigger } from '../../shared/schema/events.js';

export interface TranscriptEntry {
  speaker: Speaker;
  text: string;
  timestamp: string;
}

export interface ConversationContext {
  callId: string;
  objective: string;
  prompt?: string;
  history: TranscriptEntry[];
  turnTrigger: TurnTrigger;
}

export interface TurnResult {
  text: string;
  shouldEndCall: boolean;
  endReason?: string;
}

export interface StreamedTurn {
  textChunks: AsyncIterable<string>;
  result: Promise<TurnResult>;
}

export interface ConversationRuntime {
  generateResponse(ctx: ConversationContext): Promise<TurnResult>;
  streamResponse(ctx: ConversationContext): StreamedTurn;
}

export class JsonTextExtractor {
  private state: 'scanning' | 'extracting' | 'done' = 'scanning';
  private buf = '';

  feed(chunk: string): string {
    if (this.state === 'done') return '';
    this.buf += chunk;
    if (this.state === 'scanning') {
      const m = this.buf.match(/"text"\s*:\s*"/);
      if (!m || m.index === undefined) {
        this.buf = this.buf.slice(-20); // keep tail in case marker spans chunks
        return '';
      }
      this.buf = this.buf.slice((m.index ?? 0) + m[0].length);
      this.state = 'extracting';
    }
    let out = '';
    let i = 0;
    while (i < this.buf.length) {
      const c = this.buf[i];
      if (c === '\\' && i + 1 < this.buf.length) {
        const e = this.buf[i + 1];
        out += e === 'n' ? '\n' : e === 't' ? '\t' : e === 'r' ? '\r' : e;
        i += 2;
      } else if (c === '"') {
        this.state = 'done';
        this.buf = '';
        break;
      } else {
        out += c;
        i++;
      }
    }
    if (this.state === 'extracting') this.buf = '';
    return out;
  }
}

export function popSentences(text: string): [string[], string] {
  const sentences: string[] = [];
  const re = /(.+?[.!?]+)(?:\s+|$)/g;
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    sentences.push(m[1].trim());
    lastIndex = m.index + m[0].length;
  }
  return [sentences, text.slice(lastIndex)];
}
