import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { CallEvent } from '../../shared/schema/events.js';

export interface ArtifactWriterConfig {
  callId: string;
  artifactRoot: string;
  transcriptEnabled: boolean;
}

export class ArtifactWriter {
  private callDir: string;

  constructor(private config: ArtifactWriterConfig) {
    this.callDir = path.join(config.artifactRoot, config.callId);
  }

  get callDirectory(): string { return this.callDir; }

  async initialize(): Promise<void> {
    await fs.mkdir(this.callDir, { recursive: false });
  }

  async onEvent(event: CallEvent): Promise<void> {
    if (event.type === 'transcript.finalized') {
      if (this.config.transcriptEnabled) {
        const mdLine = `- ${event.timestamp} ${event.speaker}: ${event.text}`;
        await this.appendToTranscriptMd(mdLine);
      }
      await this.appendJsonl({ type: 'utterance', timestamp: event.timestamp, speaker: event.speaker, text: event.text, final: true });
    }

    if (event.type === 'transcript.segment') {
      await this.appendJsonl({ type: 'partial_utterance', timestamp: event.timestamp, speaker: event.speaker, text: event.text, final: false });
    }

    if (event.type === 'call.state_changed') {
      await this.appendJsonl({ type: 'call_state', timestamp: event.timestamp, state: event.state });
    }

    if (event.type === 'agent.generation_started') {
      await this.appendJsonl({ type: 'agent_generation_started', timestamp: event.timestamp, turn_id: event.turn_id, trigger: event.trigger });
    }

    if (event.type === 'agent.generation_completed') {
      await this.appendJsonl({ type: 'agent_generation_completed', timestamp: event.timestamp, turn_id: event.turn_id, text: event.text });
    }

    if (event.type === 'agent.speaking_started') {
      await this.appendJsonl({ type: 'agent_speaking_started', timestamp: event.timestamp, turn_id: event.turn_id, text: event.text });
    }

    if (event.type === 'agent.speaking_interrupted') {
      await this.appendJsonl({ type: 'tts_interrupted', timestamp: event.timestamp, turn_id: event.turn_id });
    }

    if (event.type === 'call.ended') {
      await this.appendJsonl({ type: 'call_ended', timestamp: event.timestamp, end_reason: event.end_reason, state: event.state });
    }
  }

  async writeMetadata(metadata: Record<string, unknown>): Promise<void> {
    await fs.writeFile(
      path.join(this.callDir, 'metadata.json'),
      JSON.stringify(metadata, null, 2),
      'utf8',
    );
  }

  private async appendToTranscriptMd(line: string): Promise<void> {
    const file = path.join(this.callDir, 'transcript.md');
    try {
      await fs.access(file);
      await fs.appendFile(file, `${line}\n`);
    } catch {
      await fs.writeFile(file, `# Transcript\n\n${line}\n`);
    }
  }

  private async appendJsonl(record: Record<string, unknown>): Promise<void> {
    await fs.appendFile(
      path.join(this.callDir, 'transcript.jsonl'),
      `${JSON.stringify(record)}\n`,
    );
  }
}
