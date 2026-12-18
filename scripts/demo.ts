// One throwaway Postgres cluster per recording session. Never use the app's
// configured connection string, pooler, API port, credentials or uploads.
import { execFileSync, fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createServer as createViteServer } from 'vite';

const host = '127.0.0.1';
async function freePort() {
  const server = createServer().listen(0, host);
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  await new Promise<void>(resolve => server.close(() => resolve()));
  return port;
}

function postgresBin() {
  if (process.env.PG_BIN) return process.env.PG_BIN;
  if (process.platform === 'win32') {
    const root = join(process.env.ProgramFiles || 'C:\\Program Files', 'PostgreSQL');
    if (existsSync(root)) {
      for (const version of readdirSync(root).sort((a, b) => Number(b) - Number(a))) {
        const bin = join(root, version, 'bin');
        if (existsSync(join(bin, 'initdb.exe')) && existsSync(join(bin, 'pg_ctl.exe'))) return bin;
      }
    }
  }
  return ''; // PATH
}

const bin = postgresBin();
const run = (program: string, ...args: string[]) =>
  execFileSync(join(bin, program), args, { windowsHide: true, stdio: ['ignore', 'ignore', 'inherit'] });
try {
  run('initdb', '--version');
  run('pg_ctl', '--version');
} catch {
  throw new Error('Install PostgreSQL server tools or set PG_BIN to their bin directory.');
}

const temp = realpathSync(tmpdir());
const dir = mkdtempSync(join(temp, 'myplanner-demo-'));
const data = join(dir, 'data');
const secret = () => randomBytes(32).toString('hex');
const dbPassword = secret();
const pwfile = join(dir, 'pg-password');
const control = (...args: string[]) => run('pg_ctl', '-D', data, '-w', ...args);
let api: ReturnType<typeof fork> | undefined;
function stop() {
  // Let the API release its working directory before deleting it on Windows.
  if (api?.connected) api.disconnect();
  else process.exit(0);
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, stop);
// Handle the key here so Windows doesn't send Ctrl+C to PostgreSQL as well.
if (process.stdin.isTTY) {
  process.stdin.setRawMode(true);
  process.stdin.on('data', chunk => { if (chunk.includes(3) || chunk.includes(13)) stop(); });
}
process.on('exit', () => {
  if (process.stdin.isTTY) process.stdin.setRawMode(false);
  if (existsSync(join(data, 'postmaster.pid'))) control('stop', '-m', 'fast');
  const path = realpathSync(dir);
  if (path === dir && dirname(path) === temp && basename(path).startsWith('myplanner-demo-')) {
    rmSync(path, { recursive: true, maxRetries: 3 });
  }
});

console.log('Preparing a temporary MyPlanner workspace…');
writeFileSync(pwfile, dbPassword + '\n', { mode: 0o600 });
run('initdb', '-D', data, '-U', 'planner', '--pwfile', pwfile, '--auth=scram-sha-256', '--locale=C', '-E', 'UTF8', '--no-sync');
rmSync(pwfile);
const pgPort = await freePort();
control('start', '-l', join(dir, 'postgres.log'), '-o', `-h ${host} -p ${pgPort} -k ""`);

// The isolated working directory keeps dotenv and uploaded files separate.
const apiPort = await freePort();
const port = await freePort();
const url = `http://${host}:${port}`;
const apiUrl = `http://${host}:${apiPort}`;
api = fork(new URL('./demoApi.ts', import.meta.url), [], {
  cwd: dir, stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  execArgv: ['--import', import.meta.resolve('tsx')],
  env: {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: dir, TMP: dir,
    NODE_ENV: 'test', PORT: String(apiPort), FRONTEND_URL: url,
    SESSION_SECRET: secret(), JWT_SECRET: secret(),
    DATABASE_URL: `postgresql://planner:${dbPassword}@${host}:${pgPort}/postgres`,
    OPENROUTER_API_KEY: process.env.DEMO_OPENROUTER_API_KEY,
  },
});
api.on('exit', code => process.exit(code ?? 1));
const [credentials] = await once(api, 'message');
const client = await createViteServer({
  envFile: false,
  server: { host, port, strictPort: true, allowedHosts: [host], proxy: { '/api': apiUrl, '/uploads': apiUrl } },
});
await client.listen();
console.log(`\nOpen ${url}/login in a private window.\n${credentials}\nPress Enter or Ctrl+C to discard this session.\n`);
