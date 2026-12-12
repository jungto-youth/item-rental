// Build locally and verify that the deployable Worker does not contain dev authentication.
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

const root = fileURLToPath(new URL("../../", import.meta.url));
const output = await mkdtemp(join(tmpdir(), "item-rental-production-check-"));
try {
  const result = spawnSync(process.execPath,
    [join(root, "node_modules/wrangler/bin/wrangler.js"), "deploy", "--dry-run", "--outdir", output], {
    cwd: root,
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" }, encoding: "utf8",
  });
  if (result.status !== 0) {
    console.error(result.stderr || result.error);
    throw new Error("Production bundle build failed");
  }
  const bundle = await readFile(join(output, "index.js"), "utf8");
  const sourceMap = JSON.parse(await readFile(join(output, "index.js.map"), "utf8")) as { sources: string[] };
  const forbidden = ["createDevLoginRoute", "resolveDevelopmentSession", "ensureDevAdmin", "DEV_LOGIN_CODE", "LOCAL_TEST_LOGIN", "photo-test-admin@example.invalid", "/api/dev/login"];
  for (const marker of forbidden) {
    if (bundle.includes(marker)) throw new Error(`Development authentication leaked into production: ${marker}`);
  }
  if (sourceMap.sources.some(path => path.replaceAll("\\", "/").includes("server/dev/"))) {
    throw new Error("Development source included in the production dependency graph");
  }
  // 정적 자산 보안 헤더 — public/_headers 가 dist 로 복사됐는지, 핵심 지시문이 있는지.
  const headers = await readFile(join(root, "web/dist/_headers"), "utf8");
  if (!/Strict-Transport-Security:\s*max-age=\d+/.test(headers)) {
    throw new Error("CSP/HSTS headers missing from the deployed static assets");
  }
  if (!/script-src 'self'/.test(headers) || /script-src[^;]*unsafe-inline/.test(headers)) {
    throw new Error("Content-Security-Policy must keep script-src 'self' without unsafe-inline");
  }
  console.log("Production bundle verified: development login route and administrator bootstrap are absent");
  console.log("Static security headers verified: CSP (script-src 'self') and HSTS are present");
} finally {
  await rm(output, { recursive: true, force: true });
}
