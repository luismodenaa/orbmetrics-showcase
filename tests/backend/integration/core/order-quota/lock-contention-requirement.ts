export type LockContentionVerdict = "run" | "local-limitation" | "ci-failure";

/**
 * O job de PostgreSQL real do GitHub Actions sempre define GITHUB_ACTIONS=true e o runner repassa o ambiente
 * (tests/run-backend.cjs usa ...process.env). Nesse ambiente a espera pelo lock precisa ser provada: probe incapaz
 * é falha, nunca passagem vazia. Fora do Actions (PGlite local) a limitação é apenas declarada.
 */
export function resolveLockContentionVerdict(
  environmentProvesContention: boolean,
  env: NodeJS.ProcessEnv,
): LockContentionVerdict {
  if (environmentProvesContention) return "run";
  return env.GITHUB_ACTIONS === "true" ? "ci-failure" : "local-limitation";
}

export const LOCAL_LIMITATION_MESSAGE =
  "ambiente multiplexa a sessão (PGlite): contenção de lock NÃO foi provada aqui; é exigida e provada no PostgreSQL do CI";

export const CI_FAILURE_MESSAGE =
  "GitHub Actions deve usar PostgreSQL real: o probe não detectou contenção de lock, então a espera pelo lock não foi provada";
