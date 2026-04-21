import type { CallEvent, CaptionMode } from '../../shared/schema/events.js';

export interface RendererConfig {
  callId: string;
  destination: string;
  from: string;
  captionMode: CaptionMode;
}

export class Renderer {
  private captionMode: CaptionMode;
  private lastPartialText: string | undefined;

  constructor(private config: RendererConfig) {
    this.captionMode = config.captionMode;
  }

  printHeader(): void {
    console.log(`Session: ${this.config.callId}`);
    console.log(`Destination: ${this.config.destination}`);
    console.log(`From: ${this.config.from}`);
  }

  printControls(): void {
    console.log('Controls: press q to hang up, c to toggle captions');
  }

  onEvent(event: CallEvent): void {
    switch (event.type) {
      case 'call.state_changed':
        console.log(`State: ${event.state.toLowerCase()}`);
        break;

      case 'call.ended':
        console.log(`State: ${event.state.toLowerCase()}`);
        if (event.duration_seconds != null) {
          console.log(`Duration: ${event.duration_seconds}s`);
        }
        console.log(`End reason: ${event.end_reason}`);
        if (event.message) {
          console.log(`Error detail: ${event.message}`);
        }
        break;

      case 'transcript.segment':
        if (this.captionMode === 'partial') {
          this.clearPartialLine();
          process.stdout.write(`  Them (partial): ${event.text}\r`);
          this.lastPartialText = event.text;
        }
        break;

      case 'transcript.finalized':
        if (this.captionMode !== 'off') {
          this.clearPartialLine();
          const prefix = event.speaker === 'agent' ? 'Agent'
            : event.speaker === 'callee' ? 'Them'
            : 'System';
          console.log(`${prefix}: ${event.text}`);
        }
        break;
    }
  }

  printCompletion(artifactDir: string, transcriptEnabled: boolean): void {
    if (transcriptEnabled) {
      console.log(`Transcript: ${artifactDir}/transcript.md`);
    }
    console.log(`Metadata: ${artifactDir}/metadata.json`);
  }

  printError(message: string): void {
    console.error(`Error: ${message}`);
  }

  toggleCaptions(): void {
    if (this.captionMode === 'off') {
      this.captionMode = 'final';
      console.log('[captions on]');
    } else {
      this.captionMode = 'off';
      console.log('[captions off]');
    }
  }

  private clearPartialLine(): void {
    if (this.lastPartialText) {
      const clearWidth = `  Them (partial): ${this.lastPartialText}`.length + 5;
      process.stdout.write(' '.repeat(clearWidth) + '\r');
      this.lastPartialText = undefined;
    }
  }
}
