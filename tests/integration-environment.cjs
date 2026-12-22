const TEST_DATABASE_PATTERN = /(^|[_-])test([_-]|$)/i;

function parseUrl(name, value, protocols) {
  if (!value) {
    throw new Error(`${name} é obrigatória para a suíte integrada.`);
  }

  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} precisa ser uma URL válida.`);
  }

  if (!protocols.includes(parsed.protocol)) {
    throw new Error(
      `${name} precisa usar ${protocols.join(' ou ')}, não ${parsed.protocol}`,
    );
  }

  return parsed;
}

function assertIntegrationEnvironment(environment = process.env) {
  const database = parseUrl(
    'TEST_DATABASE_URL',
    environment.TEST_DATABASE_URL,
    ['postgres:', 'postgresql:'],
  );
  const databaseName = decodeURIComponent(database.pathname.slice(1));
  if (!TEST_DATABASE_PATTERN.test(databaseName)) {
    throw new Error(
      'TEST_DATABASE_URL recusada: o nome do banco precisa conter "test".',
    );
  }

  const redis = parseUrl('TEST_REDIS_URL', environment.TEST_REDIS_URL, [
    'redis:',
    'rediss:',
  ]);

  return {
    databaseUrl: database.toString(),
    redisUrl: redis.toString(),
  };
}

module.exports = { assertIntegrationEnvironment };
