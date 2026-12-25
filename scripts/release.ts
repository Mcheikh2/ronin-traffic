/**
 * Release build. From a clean git tree, build the library and the demo and write into the output
 * folder (default `release/`, ignored by git; RONIN Labs passes `--out ../../builds/ronin-traffic`):
 *
 *   ronin-traffic-<version>.tgz        the library as an npm package (`npm pack`: dist/src, README,
 *                                      LICENSE, THIRD_PARTY_NOTICES.md, package.json)
 *   ronin-traffic-demo-<version>.zip   the demo, ready to serve with Node.js 24: `node server/serve.ts`
 *   LICENSE, THIRD_PARTY_NOTICES.md    copies beside the artifacts
 *   SHA256SUMS.txt                     checksums in `sha256sum -c` format
 *   BUILD.txt                          commit, dates, exact commands, tool versions, contents
 *
 *   npm run release [-- --out <folder>]
 *
 * It refuses to run with uncommitted changes, so the artifacts always match one commit, and it
 * removes only the files it writes itself from the output folder before writing them again.
 * Run it through npm: it calls npm (for `npm run build` and `npm pack`) through `npm_execpath`.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const outIndex = args.indexOf("--out");
const out = path.resolve(root, outIndex >= 0 && args[outIndex + 1] ? (args[outIndex + 1] as string) : "release");
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { name: string; version: string };
const npmCli = process.env["npm_execpath"];
if (!npmCli || !existsSync(npmCli)) {
  console.error("run this through npm: `npm run release` (it needs npm_execpath to call npm without a shell)");
  process.exit(1);
}

const git = (...a: string[]): string => execFileSync("git", a, { cwd: root, encoding: "utf8" }).trim();
const npm = (...a: string[]): string => execFileSync(process.execPath, [npmCli, ...a], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });

if (git("status", "--porcelain") !== "") {
  console.error("the git tree has uncommitted changes: commit them first, so the artifacts match a commit");
  process.exit(1);
}
const commit = git("rev-parse", "HEAD");
const commitDate = git("log", "-1", "--format=%cI");
const built = new Date().toISOString();

// ------------------------------------------------------------------ build
console.log(`release ${pkg.name} ${pkg.version} from commit ${commit.slice(0, 7)} into ${out}`);
rmSync(path.join(root, "dist"), { recursive: true, force: true });
npm("run", "build");

const tgzName = `${pkg.name}-${pkg.version}.tgz`;
const zipName = `${pkg.name}-demo-${pkg.version}.zip`;
mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) {
  const ours = f === "LICENSE" || f === "THIRD_PARTY_NOTICES.md" || f === "SHA256SUMS.txt" || f === "BUILD.txt" || /^ronin-traffic-(demo-)?\d+\.\d+\.\d+\.(tgz|zip)$/.test(f);
  if (ours) rmSync(path.join(out, f));
}

// ------------------------------------------------------------------ npm package
const packed = JSON.parse(npm("pack", "--json", "--pack-destination", out)) as Array<{ filename: string; files: Array<{ path: string }> }>;
const packInfo = packed[0];
if (!packInfo || packInfo.filename !== tgzName) throw new Error(`npm pack wrote ${packInfo?.filename ?? "nothing"}, expected ${tgzName}`);

// ------------------------------------------------------------------ demo bundle
/** Files of the demo bundle, relative to the project root. */
function list(dir: string, keep: (name: string) => boolean): string[] {
  const res: string[] = [];
  for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) res.push(...list(rel, keep));
    else if (e.isFile() && keep(e.name)) res.push(rel);
  }
  return res.sort();
}
const demoFiles = [
  ...list("demo", (n) => /\.(html|css|svg|woff2|txt)$/.test(n)),
  ...list("dist", (n) => n.endsWith(".js")),
  ...list("experiments/results", (n) => /\.(svg|json)$/.test(n)),
  "server/serve.ts",
  "package.json",
  "README.md",
  "LICENSE",
  "THIRD_PARTY_NOTICES.md",
];
const top = `${pkg.name}-demo-${pkg.version}`;
const runText = [
  `Ronin Traffic ${pkg.version}: browser demo (built from commit ${commit})`,
  "",
  "Requirements: Node.js 24 or newer. Nothing to install.",
  "",
  "  node server/serve.ts                 serves http://127.0.0.1:47370/ (127.0.0.1 only)",
  "  node server/serve.ts --port 47371    another port in 47370-47379",
  "",
  'Open the address in a browser. "Measured results" shows the charts of the experiment run that',
  "produced docs/RESULTS.md in the source repository. Use `node server/serve.ts`, not `npm run demo`:",
  "the bundle holds the compiled pages, not the TypeScript compiler.",
  "",
].join("\n");
const entries: Array<{ name: string; data: Buffer }> = demoFiles.map((f) => ({ name: `${top}/${f}`, data: readFileSync(path.join(root, f)) }));
entries.push({ name: `${top}/RUN.txt`, data: Buffer.from(runText, "utf8") });
writeFileSync(path.join(out, zipName), zip(entries, new Date(commitDate)));

// ------------------------------------------------------------------ notices, checksums, build record
copyFileSync(path.join(root, "LICENSE"), path.join(out, "LICENSE"));
copyFileSync(path.join(root, "THIRD_PARTY_NOTICES.md"), path.join(out, "THIRD_PARTY_NOTICES.md"));
const summed = [tgzName, zipName, "LICENSE", "THIRD_PARTY_NOTICES.md"];
const sums = summed.map((f) => `${createHash("sha256").update(readFileSync(path.join(out, f))).digest("hex")}  ${f}`);
writeFileSync(path.join(out, "SHA256SUMS.txt"), sums.join("\n") + "\n");

const size = (f: string): string => `${statSync(path.join(out, f)).size.toLocaleString("en-US")} bytes`;
const tsc = JSON.parse(readFileSync(path.join(root, "node_modules", "typescript", "package.json"), "utf8")) as { version: string };
const buildText = [
  `${pkg.name} ${pkg.version}: release build`,
  "",
  `Commit:        ${commit}`,
  `Commit date:   ${commitDate}`,
  `Built:         ${built} (UTC)`,
  `Command:       npm run release${args.length ? ` -- ${args.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(" ")}` : ""}`,
  `               (node scripts/release.ts, after npm ci, in a checkout of the commit with no uncommitted changes)`,
  `               It runs: npm run build (tsc -p tsconfig.build.json); npm pack --json --pack-destination <this folder>;`,
  `               then writes the demo zip, copies LICENSE and THIRD_PARTY_NOTICES.md and writes SHA256SUMS.txt.`,
  `Tools:         Node.js ${process.version}, npm ${npm("--version").trim()}, TypeScript ${tsc.version}, ${os.type()} ${os.release()} (${os.arch()})`,
  "",
  "Files",
  "",
  `  ${tgzName}  (${size(tgzName)})`,
  `    The library as an npm package, ${packInfo.files.length} files: ${packInfo.files.map((f) => f.path).sort().join(", ")}.`,
  `    Install: npm install ./${tgzName}   then   import { ringRoad } from "ronin-traffic";   (Node.js 24 or a browser bundler)`,
  "",
  `  ${zipName}  (${size(zipName)})`,
  `    The browser demo, ${entries.length} files under ${top}/: the pages, the compiled library and demo (dist/), the measured`,
  `    results the results page shows (experiments/results/), the static server (server/serve.ts), the fonts with their`,
  `    OFL licence texts, README.md, LICENSE, THIRD_PARTY_NOTICES.md and RUN.txt. Entry times are set to the commit date.`,
  `    Run: unzip, then  node server/serve.ts  in ${top}/ and open http://127.0.0.1:47370/ (Node.js 24 or newer).`,
  "",
  "  LICENSE, THIRD_PARTY_NOTICES.md   Apache-2.0 licence of this project and the notices for the fonts and tools;",
  "                                    both are also inside each artifact.",
  "  SHA256SUMS.txt                    check with: sha256sum -c SHA256SUMS.txt",
  "",
].join("\n");
writeFileSync(path.join(out, "BUILD.txt"), buildText);
for (const f of [...summed, "SHA256SUMS.txt", "BUILD.txt"]) console.log(`  wrote ${f} (${size(f)})`);

// ------------------------------------------------------------------ a small ZIP writer (deflate, UTF-8 names)

/** MS-DOS date and time fields of a ZIP entry. */
function dosTime(d: Date): { time: number; date: number } {
  const year = Math.max(1980, d.getUTCFullYear());
  return {
    time: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | Math.floor(d.getUTCSeconds() / 2),
    date: ((year - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate(),
  };
}

function zip(files: ReadonlyArray<{ name: string; data: Buffer }>, when: Date): Buffer {
  const { time, date } = dosTime(when);
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const packed = deflateRawSync(f.data, { level: 9 });
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, name, packed);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4); // made by
    cd.writeUInt16LE(20, 6); // needed
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt16LE(time, 12);
    cd.writeUInt16LE(date, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(packed.length, 20);
    cd.writeUInt32LE(f.data.length, 24);
    cd.writeUInt16LE(name.length, 28);
    // extra length, comment length, disk number, internal and external attributes stay 0
    cd.writeUInt32LE(offset, 42);
    central.push(cd, name);
    offset += local.length + name.length + packed.length;
  }
  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cdBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cdBuf, end]);
}
