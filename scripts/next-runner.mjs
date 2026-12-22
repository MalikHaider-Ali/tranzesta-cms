import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const nextBin = require.resolve('next/dist/bin/next');

const [subcommand = 'dev', ...rawArgs] = process.argv.slice(2);
if (subcommand !== 'dev' && subcommand !== 'start') {
  console.error(`Unsupported next-runner subcommand: ${subcommand}`);
  process.exit(1);
}

let port = process.env.PORT || '3000';
let host = '0.0.0.0';
const forwardedArgs = [];

for (let i = 0; i < rawArgs.length; i++) {
  const arg = rawArgs[i];
  if (arg === '--port' || arg === '-p') {
    if (rawArgs[i + 1]) {
      port = rawArgs[++i];
    }
    continue;
  }
  if (arg.startsWith('--port=')) {
    port = arg.slice('--port='.length);
    continue;
  }
  if (arg === '--host' || arg === '-H' || arg === '--hostname') {
    if (rawArgs[i + 1] && !rawArgs[i + 1].startsWith('-')) {
      host = rawArgs[++i];
    }
    continue;
  }
  if (arg.startsWith('--host=')) {
    host = arg.slice('--host='.length) || '0.0.0.0';
    continue;
  }
  if (arg.startsWith('--hostname=')) {
    host = arg.slice('--hostname='.length) || '0.0.0.0';
    continue;
  }
  forwardedArgs.push(arg);
}

const child = spawn(
  process.execPath,
  [nextBin, subcommand, '-p', port, '-H', host, ...forwardedArgs],
  {
    stdio: 'inherit',
    env: process.env,
  }
);

const forwardSignal = (signal) => {
  if (!child.killed) {
    child.kill(signal);
  }
};

process.on('SIGINT', () => forwardSignal('SIGINT'));
process.on('SIGTERM', () => forwardSignal('SIGTERM'));

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
