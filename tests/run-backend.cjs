const { mkdirSync, readdirSync } = require('node:fs');
const { dirname, isAbsolute, join, resolve } = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  assertIntegrationEnvironment,
} = require('./integration-environment.cjs');

const repositoryRoot = join(__dirname, '..');
const backendRoot = join(__dirname, 'backend');
const VALID_SUITES = new Set(['fast', 'integration', 'all']);
const VALID_SCOPES = new Set(['all', 'core', 'api', 'workers']);

function readOption(name, fallback) {
  const inline = process.argv
    .filter((argument) => argument.startsWith(`--${name}=`))
    .at(-1);
  if (inline) {
    return inline.slice(name.length + 3);
  }

  const index = process.argv.lastIndexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const suite = readOption('suite', 'fast');
const scope = readOption('scope', 'all');

if (!VALID_SUITES.has(suite) || !VALID_SCOPES.has(scope)) {
  console.error(
    'Uso: run-backend.cjs --suite fast|integration|all ' +
      '--scope all|core|api|workers',
  );
  process.exit(1);
}

function findSpecs(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolutePath = join(directory, entry.name);

    if (entry.isDirectory()) {
      return findSpecs(absolutePath);
    }

    return entry.isFile() && entry.name.endsWith('.spec.ts')
      ? [absolutePath]
      : [];
  });
}

const suiteDirectories =
  suite === 'fast'
    ? ['architecture', 'contract', 'unit']
    : suite === 'integration'
      ? ['integration']
      : ['architecture', 'contract', 'unit', 'integration'];

const specs = suiteDirectories
  .flatMap((directory) => findSpecs(join(backendRoot, directory)))
  .filter((spec) => {
    if (scope === 'all') {
      return true;
    }

    const normalized = spec.split('\\').join('/');
    return (
      normalized.includes(`/unit/${scope}/`) ||
      normalized.includes(`/integration/${scope}/`)
    );
  })
  .sort();

if (specs.length === 0) {
  console.error(`Nenhum teste encontrado para suite=${suite} scope=${scope}.`);
  process.exit(1);
}

const junitDestination = process.env.TEST_JUNIT_FILE
  ? isAbsolute(process.env.TEST_JUNIT_FILE)
    ? process.env.TEST_JUNIT_FILE
    : resolve(repositoryRoot, process.env.TEST_JUNIT_FILE)
  : undefined;

if (junitDestination) {
  mkdirSync(dirname(junitDestination), { recursive: true });
}

let integrationEnvironment;
if (suite === 'integration' || suite === 'all') {
  try {
    integrationEnvironment = assertIntegrationEnvironment();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

const reporterArguments = junitDestination
  ? [
      '--test-reporter=spec',
      '--test-reporter-destination=stdout',
      '--test-reporter=junit',
      `--test-reporter-destination=${junitDestination}`,
    ]
  : [];

const result = spawnSync(
  process.execPath,
  [
    '-r',
    'ts-node/register',
    '-r',
    'tsconfig-paths/register',
    '--test',
    ...reporterArguments,
    ...specs,
  ],
  {
    cwd: repositoryRoot,
    env: {
      ...process.env,
      DOTENV_CONFIG_QUIET: 'true',
      TS_NODE_PROJECT: join(__dirname, 'tsconfig.json'),
      ...(integrationEnvironment
        ? {
            DATABASE_URL: integrationEnvironment.databaseUrl,
            REDIS_URL: integrationEnvironment.redisUrl,
          }
        : {}),
    },
    stdio: 'inherit',
  },
);

if (result.error) {
  throw result.error;
}

process.exit(result.status ?? 1);
