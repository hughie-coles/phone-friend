import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { ArtifactWriter } from '../../src/cli/artifacts/writer.js';

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'phone-friend-test-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true });
});

describe('ArtifactWriter', () => {
  it('creates call directory on initialize', async () => {
    const writer = new ArtifactWriter({ callId: 'call_test', artifactRoot: tmpDir, transcriptEnabled: true });
    await writer.initialize();
    const stat = await fs.stat(path.join(tmpDir, 'call_test'));
    expect(stat.isDirectory()).toBe(true);
  });

  it('throws if directory already exists', async () => {
    const writer = new ArtifactWriter({ callId: 'call_test', artifactRoot: tmpDir, transcriptEnabled: true });
    await writer.initialize();
    await expect(writer.initialize()).rejects.toThrow();
  });

  it('writes metadata.json', async () => {
    const writer = new ArtifactWriter({ callId: 'call_test', artifactRoot: tmpDir, transcriptEnabled: true });
    await writer.initialize();
    await writer.writeMetadata({ call_id: 'call_test', state: 'COMPLETED' });
    const content = JSON.parse(await fs.readFile(path.join(tmpDir, 'call_test', 'metadata.json'), 'utf8'));
    expect(content.call_id).toBe('call_test');
    expect(content.state).toBe('COMPLETED');
  });

  it('appends finalized transcript lines to transcript.md', async () => {
    const writer = new ArtifactWriter({ callId: 'call_test', artifactRoot: tmpDir, transcriptEnabled: true });
    await writer.initialize();
    await writer.onEvent({
      type: 'transcript.finalized', call_id: 'call_test',
      timestamp: '2026-01-01T00:00:00Z', speaker: 'agent', text: 'Hello.', final: true,
    });
    const content = await fs.readFile(path.join(tmpDir, 'call_test', 'transcript.md'), 'utf8');
    expect(content).toContain('agent: Hello.');
  });

  it('does not write transcript when transcriptEnabled=false', async () => {
    const writer = new ArtifactWriter({ callId: 'call_test', artifactRoot: tmpDir, transcriptEnabled: false });
    await writer.initialize();
    await writer.onEvent({
      type: 'transcript.finalized', call_id: 'call_test',
      timestamp: '2026-01-01T00:00:00Z', speaker: 'callee', text: 'Hi.', final: true,
    });
    await expect(fs.access(path.join(tmpDir, 'call_test', 'transcript.md'))).rejects.toThrow();
  });

  it('writes jsonl records', async () => {
    const writer = new ArtifactWriter({ callId: 'call_test', artifactRoot: tmpDir, transcriptEnabled: true });
    await writer.initialize();
    await writer.onEvent({
      type: 'transcript.finalized', call_id: 'call_test',
      timestamp: '2026-01-01T00:00:00Z', speaker: 'callee', text: 'Hi.', final: true,
    });
    const content = await fs.readFile(path.join(tmpDir, 'call_test', 'transcript.jsonl'), 'utf8');
    const record = JSON.parse(content.trim().split('\n')[0]);
    expect(record.speaker).toBe('callee');
    expect(record.text).toBe('Hi.');
  });
});
