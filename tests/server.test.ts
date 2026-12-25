// The demo server is the only network boundary of the project: it must bind 127.0.0.1, serve only
// whitelisted files from its mounts, and refuse traversal, foreign Host headers and other methods.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Server } from "node:http";
import { createDemoServer, listen, parsePort, resolveRequestPath, HOST, PORT_RANGE } from "../server/serve.ts";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "site");
let server: Server;
let port = 0;

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/** Raw request: the path is sent exactly as given (Node's client does not normalise it). */
function get(rawPath: string, options: { method?: string; host?: string } = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: HOST, port, path: rawPath, method: options.method ?? "GET", headers: { Host: options.host ?? `${HOST}:${port}` } },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (c: string) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

before(async () => {
  // Use the top of the project's own port block so a running demo on 47370 does not collide.
  let lastError: unknown = null;
  for (let p = PORT_RANGE[1]; p >= PORT_RANGE[1] - 3; p--) {
    server = createDemoServer({ root: ROOT, port: p });
    try {
      port = await listen(server, p);
      return;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
});

after(() => new Promise<void>((resolve) => server.close(() => resolve())));

test("binds to 127.0.0.1 only, inside the project's port block", () => {
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  assert.equal(addr.address, "127.0.0.1");
  assert.ok(port >= PORT_RANGE[0] && port <= PORT_RANGE[1]);
});

test("serves the demo page, results page, library and results files with security headers", async () => {
  const index = await get("/");
  assert.equal(index.status, 200);
  assert.match(index.body, /fixture/);
  assert.equal(index.headers["content-type"], "text/html; charset=utf-8");
  assert.match(String(index.headers["content-security-policy"]), /default-src 'self'/);
  assert.equal(index.headers["x-content-type-options"], "nosniff");
  assert.equal((await get("/results")).status, 200);
  const lib = await get("/dist/src/lib.js");
  assert.equal(lib.status, 200);
  assert.equal(lib.headers["content-type"], "text/javascript; charset=utf-8");
  const json = await get("/results/r.json?cache=1");
  assert.equal(json.status, 200);
  assert.equal(JSON.parse(json.body).fixture, true);
});

test("refuses path traversal in every spelling", async () => {
  const attempts = [
    "/../secret.json",
    "/../secret.txt",
    "/%2e%2e/secret.txt",
    "/%2E%2E/secret.txt",
    "/dist/../secret.txt",
    "/dist/%2e%2e/%2e%2e/secret.txt",
    "/..%2fsecret.txt",
    "/..%5csecret.txt",
    "/%5c..%5csecret.txt",
    "/dist/..%5c..%5csecret.txt",
    "//secret.txt",
    "/./secret.txt",
    "/C:/Windows/win.ini",
    "/C%3a/Windows/win.ini",
    "/index.html%00.txt",
    "/index.html::$DATA",
    "/secret.txt",
    "/secret.json",
    "/results/../../secret.json",
    "/%252e%252e/secret.txt",
  ];
  for (const a of attempts) {
    const r = await get(a);
    assert.equal(r.status, 404, `${a} -> ${r.status}`);
    assert.doesNotMatch(r.body, /must never be served/, a);
  }
});

test("serves only whitelisted extensions and never lists directories", async () => {
  for (const p of ["/dist/", "/dist/src", "/dist/src/", "/results/", "/demo/index.html", "/results/r.txt", "/style.css.map", "/index.html."]) {
    const r = await get(p);
    // "/results/" is the results page alias; every other path must be refused.
    if (p === "/results/") assert.equal(r.status, 200, p);
    else assert.equal(r.status, 404, `${p} -> ${r.status}`);
  }
});

test("refuses foreign Host headers (DNS rebinding) and methods other than GET and HEAD", async () => {
  assert.equal((await get("/", { host: "evil.example" })).status, 421);
  assert.equal((await get("/", { host: `evil.example:${port}` })).status, 421);
  assert.equal((await get("/", { host: `localhost:${port}` })).status, 200);
  for (const method of ["POST", "PUT", "DELETE", "OPTIONS", "TRACE"]) {
    const r = await get("/", { method });
    assert.equal(r.status, 405, method);
    assert.equal(r.headers["allow"], "GET, HEAD");
  }
  const head = await get("/", { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.body, "");
});

test("resolveRequestPath keeps every file inside its mount", () => {
  const ok = resolveRequestPath(ROOT, "/style.css");
  assert.ok(ok);
  assert.equal(ok.file, path.join(ROOT, "demo", "style.css"));
  assert.equal(resolveRequestPath(ROOT, "/results")?.file, path.join(ROOT, "demo", "results.html"));
  assert.equal(resolveRequestPath(ROOT, "/results/r.json")?.file, path.join(ROOT, "experiments", "results", "r.json"));
  for (const bad of ["", "secret.txt", "/%E0%A4%A", "/dist/src/lib.ts", "/a\u0001.html", "/x:y.html"]) {
    assert.equal(resolveRequestPath(ROOT, bad), null, JSON.stringify(bad));
  }
});

test("the port must come from the project's block", () => {
  assert.equal(parsePort([], {}), 47370);
  assert.equal(parsePort(["--port", "47375"], {}), 47375);
  assert.equal(parsePort([], { RONIN_TRAFFIC_PORT: "47371" }), 47371);
  assert.throws(() => parsePort(["--port", "8080"], {}), RangeError);
  assert.throws(() => parsePort(["--port", "47380"], {}), RangeError);
  assert.throws(() => parsePort(["--port", "abc"], {}), RangeError);
});
