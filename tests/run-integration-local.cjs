const { join } = require('node:path');
const { spawnSync } = require('node:child_process');

const repositoryRoot = join(__dirname, '..');
const composeArguments = [
  'compose',
  '--project-name',
  'orbmetrics-test',
  '-f',
  'docker-compose.test.yml',
];
const environment = {
  ...process.env,
  TEST_DATABASE_URL:
    process.env.TEST_DATABASE_URL ??
    'postgresql://orbmetrics_test:orbmetrics_test@localhost:5435/orbmetrics_test?schema=public',
  TEST_REDIS_URL:
    process.env.TEST_REDIS_URL ?? 'redis://localhost:6381/15',
};

function run(command, arguments_, options = {}) {
  const result = spawnSync(command, arguments_, {
    cwd: repositoryRoot,
    env: environment,
    stdio: 'inherit',
    ...options,
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

let status = run('docker', [...composeArguments, 'up', '-d', '--wait']);
if (status === 0) {
  status = run('npm', ['run', 'db:migrate'], {
    env: { ...environment, DATABASE_URL: environment.TEST_DATABASE_URL },
  });
}
if (status === 0) {
  status = run(process.execPath, [
    join(__dirname, 'run-backend.cjs'),
    '--suite',
    'integration',
    '--scope',
    'all',
  ]);
}

if (!process.argv.includes('--keep')) {
  const cleanupStatus = run('docker', [
    ...composeArguments,
    'down',
    '--volumes',
    '--remove-orphans',
  ]);
  if (status === 0) status = cleanupStatus;
}

process.exit(status);
