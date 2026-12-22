const { readFileSync } = require('node:fs');
const { join, relative } = require('node:path');

const repositoryRoot = join(__dirname, '..');
const METRIC_NAMES = ['statements', 'branches', 'functions', 'lines'];
const COVERAGE_SCOPES = {
  core: ['core/src/'],
  api: ['apps/api/src/', 'apps/operational-mcp/src/', 'apps/customer-mcp/src/'],
  workers: ['apps/workers/src/'],
  global: [
    'core/src/',
    'apps/api/src/',
    'apps/operational-mcp/src/',
    'apps/customer-mcp/src/',
    'apps/workers/src/',
  ],
};

function aggregateCoverage(summary, root, prefixes) {
  const metrics = Object.fromEntries(
    METRIC_NAMES.map((metric) => [metric, { covered: 0, total: 0 }]),
  );
  let fileCount = 0;

  for (const [file, result] of Object.entries(summary)) {
    if (file === 'total') continue;
    const repositoryPath = relative(root, file).split('\\').join('/');
    if (!prefixes.some((prefix) => repositoryPath.startsWith(prefix))) continue;

    fileCount += 1;
    for (const metric of METRIC_NAMES) {
      metrics[metric].covered += result[metric].covered;
      metrics[metric].total += result[metric].total;
    }
  }

  if (fileCount === 0) {
    throw new Error(`Coverage vazio para ${prefixes.join(', ')}`);
  }

  return Object.fromEntries(
    METRIC_NAMES.map((metric) => {
      const { covered, total } = metrics[metric];
      return [metric, total === 0 ? 100 : (covered / total) * 100];
    }),
  );
}

function evaluateCoverage(summary, configuration, root = repositoryRoot) {
  return Object.entries(COVERAGE_SCOPES).map(([scope, prefixes]) => {
    const actual = aggregateCoverage(summary, root, prefixes);
    const thresholds = configuration[scope];
    const failures = METRIC_NAMES.filter(
      (metric) => actual[metric] + Number.EPSILON < thresholds[metric],
    );
    return { scope, actual, thresholds, failures };
  });
}

function main() {
  const summary = JSON.parse(
    readFileSync(
      join(repositoryRoot, 'coverage/backend/coverage-summary.json'),
      'utf8',
    ),
  );
  const configuration = JSON.parse(
    readFileSync(join(__dirname, 'backend/coverage-thresholds.json'), 'utf8'),
  );
  const results = evaluateCoverage(summary, configuration);

  console.log('\nRatchet de coverage por pacote');
  for (const result of results) {
    const values = METRIC_NAMES.map(
      (metric) =>
        `${metric}=${result.actual[metric].toFixed(2)}%/${result.thresholds[metric].toFixed(2)}%`,
    );
    console.log(`- ${result.scope}: ${values.join(' | ')}`);
  }

  if (results.some((result) => result.failures.length > 0)) {
    console.error('\nCoverage abaixo do ratchet versionado.');
    process.exit(1);
  }

  console.log('\nCoverage preservado acima do ratchet.');
}

if (require.main === module) {
  main();
}

module.exports = {
  COVERAGE_SCOPES,
  METRIC_NAMES,
  aggregateCoverage,
  evaluateCoverage,
};
