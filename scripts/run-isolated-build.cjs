const path = require('node:path');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const { randomUUID } = require('node:crypto');

const preload = path.resolve(__dirname, 'build-isolation-preload.cjs');
const nextCli = require.resolve('next/dist/bin/next');
const requireOption = `--require=${preload.replace(/\\/g, '/')}`;
const attemptsFile = path.join(os.tmpdir(), `dentairec-build-isolation-${randomUUID()}.log`);
const env = {
  ...process.env,
  NODE_OPTIONS: [process.env.NODE_OPTIONS, requireOption].filter(Boolean).join(' '),
  BUILD_ISOLATION_ATTEMPTS_FILE: attemptsFile,
};

const result = spawnSync(process.execPath, [nextCli, 'build'], { stdio: 'inherit', env });
if (result.error) throw result.error;
const attempts = fs.existsSync(attemptsFile) ? fs.readFileSync(attemptsFile, 'utf8').trim() : '';
if (fs.existsSync(attemptsFile)) fs.unlinkSync(attemptsFile);
if (attempts) {
  process.stderr.write(`\nBuild isolation detected blocked external network attempts:\n${attempts}\n`);
  process.exit(1);
}
process.exit(result.status ?? 1);
