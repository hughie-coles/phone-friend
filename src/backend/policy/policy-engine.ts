export interface PolicyConfig {
  allowlistMode: boolean;
  allowlist?: Set<string>;
  recordingAllowed: boolean;
}

export type PolicyResult = { allowed: true } | { allowed: false; error: string };

export class PolicyEngine {
  constructor(private config: PolicyConfig) {}

  checkAllowlist(destination: string): PolicyResult {
    if (!this.config.allowlistMode) return { allowed: true };
    if (this.config.allowlist?.has(destination)) return { allowed: true };
    return { allowed: false, error: 'Destination number is not in the allowlist' };
  }

  checkRecording(recordingRequested: boolean): PolicyResult {
    if (!recordingRequested) return { allowed: true };
    if (this.config.recordingAllowed) return { allowed: true };
    return { allowed: false, error: 'Recording is not permitted by environment policy' };
  }
}
