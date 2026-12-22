const { appendFileSync, existsSync, readFileSync } = require('node:fs');
const { isAbsolute, relative } = require('node:path');
const {
  METRIC_NAMES: METRICS,
  aggregateCoverage,
  evaluateCoverage,
} = require('./check-coverage.cjs');

const MAX_ANNOTATIONS = 50;
const MAX_FAILURE_DETAILS = 20;

function readOption(name) {
  const inline = process.argv.find((argument) =>
    argument.startsWith(`--${name}=`),
  );
  if (inline) return inline.slice(name.length + 3);

  const index = process.argv.lastIndexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function decodeXml(value = '') {
  return value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');
}

function parseAttributes(source) {
  const attributes = {};
  const pattern = /([\w:-]+)=(?:"([^"]*)"|'([^']*)')/g;
  for (const match of source.matchAll(pattern)) {
    attributes[match[1]] = decodeXml(match[2] ?? match[3]);
  }
  return attributes;
}

function repositoryPath(file, repositoryRoot) {
  if (!file) return undefined;
  const normalized = file.replaceAll('\\', '/');
  if (isAbsolute(file)) {
    const local = relative(repositoryRoot, file).replaceAll('\\', '/');
    if (!local.startsWith('../')) return local;
  }

  const marker = normalized.match(/(?:^|\/)((?:apps|core|tests)\/.*)$/);
  return marker?.[1] ?? normalized;
}

function failureLocation(failure, fallbackFile, repositoryRoot) {
  const locations = [...failure.matchAll(/\(([^()\r\n]+):(\d+):(\d+)\)/g)];
  const preferred =
    locations.find((match) => /\/(?:apps|core|tests)\//.test(match[1])) ??
    locations[0];

  return {
    file: repositoryPath(preferred?.[1] ?? fallbackFile, repositoryRoot),
    line: preferred ? Number(preferred[2]) : undefined,
    column: preferred ? Number(preferred[3]) : undefined,
  };
}

function parseJunitReport(xml, repositoryRoot = process.cwd()) {
  const totals = {};
  for (const match of xml.matchAll(
    /<!--\s*(tests|suites|pass|fail|cancelled|skipped|todo|duration_ms)\s+([\d.]+)\s*-->/g,
  )) {
    totals[match[1]] = Number(match[2]);
  }

  const failures = [];
  const testcasePattern = /<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g;
  for (const testcase of xml.matchAll(testcasePattern)) {
    const attributes = parseAttributes(testcase[1]);
    const body = testcase[2] ?? '';
    const failure = body.match(
      /<(failure|error)\b([^>]*)>([\s\S]*?)<\/\1>/,
    );
    if (!failure) continue;

    const failureAttributes = parseAttributes(failure[2]);
    const details = decodeXml(failure[3]).trim();
    failures.push({
      name: attributes.name ?? 'Teste sem nome',
      message:
        failureAttributes.message ??
        attributes.failure ??
        details.split('\n').find(Boolean) ??
        'Teste falhou',
      details,
      ...failureLocation(details, attributes.file, repositoryRoot),
    });
  }

  if (totals.tests === undefined) {
    totals.tests = [...xml.matchAll(/<testcase\b/g)].length;
    totals.fail = failures.length;
    totals.pass = totals.tests - totals.fail;
  }

  return { totals, failures };
}

function escapeCommandProperty(value) {
  return String(value)
    .replaceAll('%', '%25')
    .replaceAll('\r', '%0D')
    .replaceAll('\n', '%0A')
    .replaceAll(':', '%3A')
    .replaceAll(',', '%2C');
}

function escapeCommandData(value) {
  return String(value)
    .replaceAll('%', '%25')
    .replaceAll('\r', '%0D')
    .replaceAll('\n', '%0A');
}

function emitAnnotation(level, properties, message) {
  const metadata = Object.entries(properties)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${escapeCommandProperty(value)}`)
    .join(',');
  process.stdout.write(
    `::${level}${metadata ? ` ${metadata}` : ''}::${escapeCommandData(message)}\n`,
  );
}

function markdownCell(value) {
  return String(value ?? '—')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('|', '\\|')
    .replaceAll('\n', ' ');
}

function formatDuration(milliseconds) {
  if (!Number.isFinite(milliseconds)) return '—';
  if (milliseconds < 1000) return `${milliseconds.toFixed(0)} ms`;
  const seconds = milliseconds / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  return `${Math.floor(seconds / 60)} min ${(seconds % 60).toFixed(0)} s`;
}

function testSummary(title, report) {
  const { totals, failures } = report;
  const icon = failures.length > 0 || totals.fail > 0 ? '❌' : '✅';
  const lines = [
    `## ${icon} ${title}`,
    '',
    '| Testes | Passaram | Falharam | Ignorados | Duração |',
    '| ---: | ---: | ---: | ---: | ---: |',
    `| ${totals.tests ?? 0} | ${totals.pass ?? 0} | ${totals.fail ?? failures.length} | ${(totals.skipped ?? 0) + (totals.cancelled ?? 0) + (totals.todo ?? 0)} | ${formatDuration(totals.duration_ms)} |`,
    '',
  ];

  if (failures.length > 0) {
    lines.push('### Falhas', '');
    for (const failure of failures.slice(0, MAX_FAILURE_DETAILS)) {
      const location = failure.file
        ? `${failure.file}${failure.line ? `:${failure.line}` : ''}`
        : 'localização indisponível';
      const details = failure.details
        .split('\n')
        .slice(0, 14)
        .join('\n')
        .replaceAll('```', '``\u200b`');
      lines.push(
        `<details><summary><strong>${markdownCell(failure.name)}</strong> — ${markdownCell(location)}</summary>`,
        '',
        `> ${markdownCell(failure.message)}`,
        '',
        '```text',
        details,
        '```',
        '</details>',
        '',
      );
    }
    if (failures.length > MAX_FAILURE_DETAILS) {
      lines.push(
        `Mais ${failures.length - MAX_FAILURE_DETAILS} falha(s) estão disponíveis no log completo do job.`,
        '',
      );
    }
  }

  return lines.join('\n');
}

function coverageSummary(summary, thresholds, repositoryRoot) {
  const results = evaluateCoverage(summary, thresholds, repositoryRoot);
  const lines = [
    '## 📊 Coverage do backend',
    '',
    '| Escopo | Statements | Branches | Functions | Lines | Status |',
    '| --- | ---: | ---: | ---: | ---: | :---: |',
  ];

  for (const result of results) {
    const value = (metric) =>
      `${result.actual[metric].toFixed(2)}% / ${result.thresholds[metric].toFixed(2)}%`;
    lines.push(
      `| ${result.scope} | ${value('statements')} | ${value('branches')} | ${value('functions')} | ${value('lines')} | ${result.failures.length === 0 ? '✅' : '❌'} |`,
    );
    if (result.failures.length > 0) {
      emitAnnotation(
        'error',
        {
          file: 'tests/backend/coverage-thresholds.json',
          title: `Coverage abaixo do ratchet — ${result.scope}`,
        },
        `Métricas abaixo do mínimo: ${result.failures.join(', ')}.`,
      );
    }
  }

  lines.push('', 'Valores exibidos como **atual / mínimo versionado**.', '');
  return lines.join('\n');
}

function appendSummary(content, destination) {
  if (!destination) return;
  appendFileSync(destination, `${content}\n`);
}

function main() {
  const title = readOption('title') ?? 'Testes do backend';
  const junitFile = readOption('junit');
  const coverageFile = readOption('coverage');
  const thresholdsFile = readOption('thresholds');
  const summaryDestination = readOption('summary') ?? process.env.GITHUB_STEP_SUMMARY;
  const sections = [];

  if (junitFile && existsSync(junitFile)) {
    const report = parseJunitReport(readFileSync(junitFile, 'utf8'));
    sections.push(testSummary(title, report));
    for (const failure of report.failures.slice(0, MAX_ANNOTATIONS)) {
      emitAnnotation(
        'error',
        {
          file: failure.file,
          line: failure.line,
          col: failure.column,
          title: `${title} — ${failure.name}`,
        },
        failure.message,
      );
    }
    if (report.failures.length > MAX_ANNOTATIONS) {
      emitAnnotation(
        'warning',
        { title },
        `Annotations limitadas às primeiras ${MAX_ANNOTATIONS} falhas; consulte o Job Summary e o log.`,
      );
    }
  } else if (junitFile) {
    const message = `Relatório JUnit não foi gerado em ${junitFile}. Verifique as etapas anteriores.`;
    emitAnnotation('warning', { title }, message);
    sections.push(`## ⚠️ ${title}\n\n${message}\n`);
  }

  if (
    coverageFile &&
    thresholdsFile &&
    existsSync(coverageFile) &&
    existsSync(thresholdsFile)
  ) {
    sections.push(
      coverageSummary(
        JSON.parse(readFileSync(coverageFile, 'utf8')),
        JSON.parse(readFileSync(thresholdsFile, 'utf8')),
        process.cwd(),
      ),
    );
  } else if (coverageFile) {
    const message = 'O relatório de coverage não foi gerado.';
    emitAnnotation('warning', { title: 'Coverage do backend' }, message);
    sections.push(`## ⚠️ Coverage do backend\n\n${message}\n`);
  }

  appendSummary(sections.join('\n'), summaryDestination);
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    emitAnnotation('warning', { title: 'Relatório dos testes' }, message);
    appendSummary(
      `## ⚠️ Relatório dos testes\n\nNão foi possível gerar o resumo: ${message}\n`,
      readOption('summary') ?? process.env.GITHUB_STEP_SUMMARY,
    );
  }
}

module.exports = {
  aggregateCoverage,
  coverageSummary,
  parseJunitReport,
  testSummary,
};
