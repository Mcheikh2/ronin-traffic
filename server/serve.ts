/**
 * Static file server for the browser demo. Binds to 127.0.0.1 only, serves GET and HEAD from a
 * fixed set of roots with an extension whitelist, refuses path traversal and foreign Host headers.
 *
 *   node server/serve.ts [--port 47370]
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { realpathSync, statSync, createReadStream } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const HOST = "127.0.0.1";
export const DEFAULT_PORT = 47370;
/** The project's port block (coordination/CONVENTIONS.md). */
export const PORT_RANGE: readonly [number, number] = [47370, 47379];

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Cache-Control": "no-store",
};

/** URL prefix -> directory (relative to the project root) and the extensions it may serve. */
interface Mount {
  readonly prefix: string;
  readonly dir: string;
  readonly extensions: readonly string[];
}

const MOUNTS: readonly Mount[] = [
  { prefix: "/dist/", dir: "dist", extensions: [".js"] },
  { prefix: "/results/", dir: "experiments/results", extensions: [".json", ".svg"] },
  { prefix: "/", dir: "demo", extensions: [".html", ".css", ".woff2", ".svg", ".txt"] },
];

export interface ServeOptions {
  /** Project root containing demo/, dist/ and experiments/results/. */
  readonly root: string;
  readonly port?: number;
}

function send(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, { ...SECURITY_HEADERS, "Content-Type": "text/plain; charset=utf-8", "Content-Length": Buffer.byteLength(body) });
  res.end(body);
}

/** A file a request may read, and the mount directory it must stay inside. */
export interface ResolvedPath {
  readonly file: string;
  readonly base: string;
}

/**
 * Map a request path to a file inside one of the mounts, or null when it must be refused.
 * Exported for tests.
 */
export function resolveRequestPath(root: string, rawUrl: string): ResolvedPath | null {
  const q = rawUrl.indexOf("?");
  const rawPath = q >= 0 ? rawUrl.slice(0, q) : rawUrl;
  if (!rawPath.startsWith("/")) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  // Refuse anything that could change meaning after decoding: NUL and control characters,
  // backslashes, colons (drive letters, NTFS alternate data streams), dot segments.
  if (/[\u0000-\u001f\u007f\\:]/.test(decoded)) return null;
  if (decoded.split("/").some((seg) => seg === ".." || seg === ".")) return null;
  if (decoded.includes("//")) return null;
  const pathname = decoded === "/" ? "/index.html" : decoded === "/results" || decoded === "/results/" ? "/results.html" : decoded;
  for (const m of MOUNTS) {
    if (!pathname.startsWith(m.prefix)) continue;
    const rel = pathname.slice(m.prefix.length);
    if (rel.length === 0) return null;
    const ext = path.extname(rel).toLowerCase();
    if (!m.extensions.includes(ext)) return null;
    const base = path.resolve(root, m.dir);
    const full = path.resolve(base, rel);
    if (!full.startsWith(base + path.sep)) return null;
    return { file: full, base };
  }
  return null;
}

function allowedHost(host: string | undefined, port: number): boolean {
  if (!host) return false;
  return host === `${HOST}:${port}` || host === `localhost:${port}`;
}

export function createDemoServer(options: ServeOptions): Server {
  const root = path.resolve(options.root);
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : (options.port ?? DEFAULT_PORT);
    if (!allowedHost(req.headers.host, port)) return send(res, 421, "Misdirected request: unknown Host header\n");
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.setHeader("Allow", "GET, HEAD");
      return send(res, 405, "Method not allowed\n");
    }
    const resolved = resolveRequestPath(root, req.url ?? "/");
    if (!resolved) return send(res, 404, "Not found\n");
    let real: string;
    try {
      real = realpathSync(resolved.file);
      const st = statSync(real);
      if (!st.isFile()) return send(res, 404, "Not found\n");
      // A symbolic link must not lead out of its mount directory.
      if (!real.startsWith(realpathSync(resolved.base) + path.sep)) return send(res, 404, "Not found\n");
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        "Content-Type": CONTENT_TYPES[path.extname(real).toLowerCase()] ?? "application/octet-stream",
        "Content-Length": st.size,
      });
    } catch {
      return send(res, 404, "Not found\n");
    }
    if (req.method === "HEAD") return res.end();
    const stream = createReadStream(real);
    stream.on("error", () => res.destroy());
    stream.pipe(res);
  });
  return server;
}

/** Start listening on 127.0.0.1; resolves with the bound port. */
export function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, HOST, () => {
      const addr = server.address();
      resolve(typeof addr === "object" && addr ? addr.port : port);
    });
  });
}

/** Port from --port or RONIN_TRAFFIC_PORT; must lie in PORT_RANGE. Exported for tests. */
export function parsePort(argv: readonly string[], env: NodeJS.ProcessEnv = process.env): number {
  const i = argv.indexOf("--port");
  const raw = i >= 0 ? argv[i + 1] : env["RONIN_TRAFFIC_PORT"];
  if (raw === undefined) return DEFAULT_PORT;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < PORT_RANGE[0] || port > PORT_RANGE[1]) {
    throw new RangeError(`port must be an integer in ${PORT_RANGE[0]}-${PORT_RANGE[1]}, got ${raw}`);
  }
  return port;
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // Works from the source tree (server/serve.ts) and from the compiled tree (dist/server/serve.js).
  const root = path.basename(path.dirname(here)) === "dist" ? path.resolve(here, "..", "..") : path.resolve(here, "..");
  const port = parsePort(process.argv.slice(2));
  const server = createDemoServer({ root, port });
  listen(server, port)
    .then((p) => console.log(`Ronin Traffic demo: http://${HOST}:${p}/  (Ctrl+C to stop)`))
    .catch((err: unknown) => {
      const code = (err as { code?: string }).code;
      const hint = code === "EADDRINUSE" ? ` (port ${port} is in use: pass --port with a free port in ${PORT_RANGE[0]}-${PORT_RANGE[1]})` : "";
      console.error(`could not start the demo server: ${err instanceof Error ? err.message : String(err)}${hint}`);
      process.exit(1);
    });
}
