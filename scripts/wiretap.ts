import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const [logFile, command, ...args] = process.argv.slice(2);
if (!logFile || !command) {
  process.stderr.write('usage: node scripts/wiretap.ts <log-file> <command> [args...]\n');
  process.exit(2);
}

const server = spawn(command, args, { stdio: ['pipe', 'pipe', 'inherit'] });
const record = (direction: string, line: string): void => {
  appendFileSync(logFile, `${new Date().toISOString()} ${direction} ${line}\n`);
};

createInterface({ input: process.stdin }).on('line', (line) => {
  record('client→server', line);
  server.stdin.write(`${line}\n`);
});
process.stdin.on('end', () => server.stdin.end());

createInterface({ input: server.stdout }).on('line', (line) => {
  record('server→client', line);
  process.stdout.write(`${line}\n`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => server.kill(signal));
}
server.on('exit', (code) => process.exit(code ?? 0));
