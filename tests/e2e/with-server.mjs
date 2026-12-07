// Runs another script with the local server up, then stops the server.
// Usage: node tests/e2e/with-server.mjs <script> [args...]
import { spawn } from 'node:child_process';

const server = spawn(process.execPath, ['scripts/serve.mjs', '4173'], { stdio: 'ignore' });
await new Promise((resolve) => { setTimeout(resolve, 800); });
const child = spawn(process.execPath, process.argv.slice(2), { stdio: 'inherit' });
child.on('exit', (code) => {
  server.kill();
  process.exit(code ?? 1);
});
