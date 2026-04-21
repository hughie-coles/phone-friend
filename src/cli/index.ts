#!/usr/bin/env node
// src/cli/index.ts
import 'dotenv/config';
import { Command } from 'commander';
import { runCall } from './commands/call.js';

const program = new Command();

program
  .name('phone-friend')
  .description('Outbound AI phone calling from the CLI')
  .version('0.1.0');

program
  .command('call <destination>')
  .description('Place an outbound AI phone call')
  .option('--from <number>', 'Source phone number (E.164 +1)')
  .option('--voice <voice-id>', 'ElevenLabs voice ID (env: PHONE_FRIEND_DEFAULT_VOICE)')
  .option('--prompt-file <path>', 'System prompt file path')
  .option('--objective <text>', 'Call objective')
  .option('--disclosure <on|off>', 'Enable AI disclosure before conversation (default: "off")')
  .option('--transcript <on|off>', 'Enable transcript saving (default: "on")')
  .option('--recording <on|off>', 'Enable call recording (default: "off")')
  .option('--max-duration-seconds <int>', 'Max call duration in seconds, 30-7200 (default: 1800)')
  .option('--greeting-timeout-seconds <float>', 'Greeting wait window in seconds, 0-5 (default: 2.0)')
  .option('--post-turn-silence-seconds <int>', 'Silence before reprompt in seconds, 1-15 (default: 5)')
  .option('--caption-mode <off|final|partial>', 'Live transcript display mode (default: "final")')
  .option('--backend-timeout-seconds <int>', 'Backend request timeout in seconds (default: 15)')
  .action(runCall);

program.parse();
