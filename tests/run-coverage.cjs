const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');

const repositoryRoot = join(__dirname, '..');
const exclusions = JSON.parse(
  readFileSync(join(__dirname, 'backend/coverage-exclusions.json'), 'utf8'),
);
const shouldCheck = process.argv.includes('--check');
const runnerArguments = process.argv
  .slice(2)
  .filter((argument) => argument !== '--check');

const nycArguments = [
  require.resolve('nyc/bin/nyc.js'),
  '--all',
  '--clean',
  '--extension=.ts',
  '--report-dir=coverage/backend',
  '--temp-dir=coverage/backend/tmp',
  '--reporter=text-summary',
  '--reporter=json-summary',
  '--reporter=html',
  '--reporter=lcov',
  '--include=core/src/**/*.ts',
  '--include=apps/api/src/**/*.ts',
  '--include=apps/operational-mcp/src/**/*.ts',
  '--include=apps/customer-mcp/src/**/*.ts',
  '--include=apps/workers/src/**/*.ts',
  '--exclude=**/*.spec.ts',
  '--exclude=**/*.test.ts',
  '--exclude=**/*.d.ts',
  ...[...exclusions.entrypoints, ...exclusions.typeOnly].map(
    (file) => `--exclude=${file}`,
  ),
  process.execPath,
  join(__dirname, 'run-backend.cjs'),
  ...runnerArguments,
];

const coverageResult = spawnSync(process.execPath, nycArguments, {
  cwd: repositoryRoot,
  env: process.env,
  stdio: 'inherit',
});

if (coverageResult.error) {
  throw coverageResult.error;
}

if ((coverageResult.status ?? 1) !== 0 || !shouldCheck) {
  process.exit(coverageResult.status ?? 1);
}

const checkResult = spawnSync(
  process.execPath,
  [join(__dirname, 'check-coverage.cjs')],
  {
    cwd: repositoryRoot,
    env: process.env,
    stdio: 'inherit',
  },
);

if (checkResult.error) {
  throw checkResult.error;
}

process.exit(checkResult.status ?? 1);
