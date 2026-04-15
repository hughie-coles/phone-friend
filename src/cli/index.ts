// src/cli/index.ts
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
  .option('--voice <voice-id>', 'Voice ID')
  .option('--prompt-file <path>', 'System prompt file path')
  .option('--objective <text>', 'Call objective')
  .option('--disclosure <on|off>', 'Enable AI disclosure before conversation')
  .option('--transcript <on|off>', 'Enable transcript saving')
  .option('--recording <on|off>', 'Enable call recording')
  .option('--max-duration-seconds <int>', 'Max call duration (30-7200)')
  .option('--greeting-timeout-seconds <float>', 'Greeting wait window (0-5)')
  .option('--post-turn-silence-seconds <int>', 'Silence before reprompt (1-15)')
  .option('--caption-mode <off|final|partial>', 'Live transcript display mode')
  .option('--backend-timeout-seconds <int>', 'Backend request timeout')
  .action(runCall);

program.parse();
