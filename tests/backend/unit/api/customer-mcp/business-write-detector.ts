/**
 * Static detector for business writes on the customer MCP read path.
 * Technical state (in-memory limiter/gate collections) and the single allowlisted
 * connection write (lastUsedAt) are not business writes and are deliberately ignored.
 */

const TECHNICAL_WRITE_FILES = ["mcp-authorization.service.ts"];

const PERSISTENCE_WRITE = /\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/g;
const RAW_OR_TRANSACTION = /\$executeRaw(Unsafe)?|\$transaction/;
const JOB_OR_NETWORK = /\benqueue\w*\(|\bqueue\.add\(|\bfetch\(|\baxios\b/;
const CONNECTION_TOUCH = /\.touchLastUsed\(/;
const COLLECTION_DECLARATION = /\b(\w+)\s*(?::[^=;]+)?=\s*new (?:Map|Set)\b/g;

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/** Returns a description per business write found in `source`; empty when the file is clean. */
export function findBusinessWrites(source: string, fileName: string): string[] {
  const code = stripComments(source);
  const collections = new Set<string>();
  for (const match of code.matchAll(COLLECTION_DECLARATION)) {
    collections.add(match[1]);
  }
  const findings: string[] = [];
  for (const match of code.matchAll(PERSISTENCE_WRITE)) {
    const before = code.slice(0, match.index);
    const receiver = /([\w$]+)\s*$/.exec(before)?.[1] ?? "";
    if (!collections.has(receiver)) {
      findings.push(`persistence write ${match[0]} on ${receiver || "expression"}`);
    }
  }
  if (RAW_OR_TRANSACTION.test(code)) {
    findings.push("raw SQL or transaction");
  }
  if (JOB_OR_NETWORK.test(code)) {
    findings.push("job enqueue or network call");
  }
  if (CONNECTION_TOUCH.test(code) && !TECHNICAL_WRITE_FILES.some((allowed) => fileName.endsWith(allowed))) {
    findings.push("connection write outside the authorization service");
  }
  return findings;
}
