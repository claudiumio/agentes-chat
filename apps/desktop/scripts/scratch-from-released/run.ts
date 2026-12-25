/**
 * One case of the released desktop app updating itself to a build published nowhere, on GitHub's macOS or Windows
 * machine: `bun run.ts <case>`, from the repo's root, with the released bundle in builds/old, the new one in builds/new
 * and a certificate for the update server's name in tls/. This machine alone answers for that name. What it saw goes
 * to seen/.
 */
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import dgram from "node:dgram";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import { join, relative, resolve } from "node:path";

const CASE = process.argv[2] ?? "";
const mac = process.platform === "darwin";
const suffix = mac ? "_universal.app.tar.gz" : process.env.SUFFIX?.startsWith("arm64") ? "_arm64-setup.exe" : "_x64-setup.exe";
const versionIn = (dir: string) => readdirSync(dir).find((f) => f.endsWith(suffix))?.split("_")[1] ?? "";
const OLD_FILE = versionIn("builds/old");
const NEW = versionIn("builds/new");
/**
 * The updater takes only a version above its own, and the one the bundle was signed as. A build that still has the
 * released number can be installed by the released app only when that one says a lower number: the number alone is
 * changed, in place, and everything else is the released app's. `whole` and `earlier` change nothing.
 */
const RENUMBERED = NEW === OLD_FILE && ["person", "said-no", "night-login", "night-open"].includes(CASE);
const OLD = RENUMBERED ? "0.9.25" : OLD_FILE;
/** How the test names the new build's page: its number, with the new build's own program installed (`newProgram`). */
const RUNS = `${NEW} new`;
/** The cases that look at notifications too. */
const NOTICES = ["person", "earlier", "said-no", "toasts"].includes(CASE);

const ID = "chat.agentes.desktop";
const NAME = "app.agentes.chat";
const SITE = "http://127.0.0.1:8788";
const PAGE = "/org/acme/c/general";
const MIN = 60_000;
const oldBundle = resolve("builds/old", `agentes_${OLD_FILE}${suffix}`);
const newBundle = resolve("builds/new", `agentes_${NEW}${suffix}`);
const seen = resolve("seen");
const here = import.meta.dir;
const home = os.homedir();
mkdirSync(seen, { recursive: true });
/** The app's processes must outlive a step, as on a person's computer: the job's cleanup looks for this name. */
delete process.env.RUNNER_TRACKING_ID;

const started = Date.now();
const clock = (at = Date.now()) => {
  const s = Math.round((at - started) / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};
const log = (line: string) => {
  const text = `[${clock()}] ${line}`;
  console.log(text);
  appendFileSync(join(seen, "log.txt"), `${text}\n`);
};
const results: { ok: boolean; what: string }[] = [];
const check = (ok: boolean, what: string) => {
  results.push({ ok, what });
  log(`${ok ? "PASS" : "FAIL"} ${what}`);
  return ok;
};
const sleep = (ms: number) => Bun.sleep(ms);
async function until<T>(what: string, ms: number, get: () => T | Promise<T>): Promise<T | null> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await get();
    if (v) return v;
    await sleep(500);
  }
  log(`gave up after ${Math.round(ms / 1000)} s: ${what}`);
  return null;
}
/** Both outputs: codesign and security say what they found on the second one. */
function sh(cmd: string[], quiet = true): string {
  const r = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "pipe", env: process.env });
  const out = [r.stdout, r.stderr].map((o) => o.toString().trim()).filter(Boolean).join("\n");
  if (!quiet || r.exitCode !== 0) log(`$ ${cmd.join(" ").slice(0, 200)} -> ${r.exitCode} ${out}`.slice(0, 900));
  return out;
}
async function later(cmd: string[]): Promise<string> {
  const p = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe", env: process.env });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  if ((await p.exited) !== 0 && err.trim()) log(`$ ${cmd.slice(-3).join(" ")} -> ${p.exitCode} ${err.trim()}`.slice(0, 600));
  return out.trim();
}
/** Windows: starts a program on its own; with a pipe of ours it would keep us waiting until it ends. */
const launch = (...a: string[]) => void Bun.spawn(["cmd", "/c", "start", "", ...a], { stdio: ["ignore", "ignore", "ignore"], env: process.env });
const ps = (line: string) => later(["pwsh", "-NoProfile", "-Command", line]);
const sha = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 16);

// ───────────── the update server: this machine answers for its name ─────────────

const offer = { on: false, version: NEW, signature: "", waits: 0 };
const asked = { latest: [] as { at: number; who: string }[], update: [] as { at: number; current: string }[] };
const downloads: { at: number; end: number; sent: number; of: number; done: boolean }[] = [];
const doors = { opened: 0, requests: 0 };
const who = (req: http.IncomingMessage) => (req.headers["user-agent"] ?? "").replace(/^(Mozilla\/\S+).*$/, "$1 (the page)");
const updates = https.createServer({ key: readFileSync("tls/key.pem"), cert: readFileSync("tls/cert.pem") }, async (req, res) => {
  doors.requests++;
  const url = new URL(req.url ?? "/", `https://${NAME}`);
  const json = (o: unknown) => {
    res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": "no-store" });
    res.end(JSON.stringify(o));
  };
  if (url.pathname === "/whose") return void res.end("the test's own server");
  const name = `agentes_${offer.version}${suffix}`;
  if (offer.on && url.pathname === "/api/desktop/latest") {
    if (offer.waits) await sleep(offer.waits);
    asked.latest.push({ at: Date.now(), who: who(req) });
    log(`server: ${url.pathname}${url.search} by ${who(req)} -> ${offer.version}`);
    return json({ version: offer.version, notes: "- The newer build of the test", url: `https://${NAME}/api/desktop/download/${offer.version}/${name}` });
  }
  if (offer.on && url.pathname === "/api/desktop/update") {
    asked.update.push({ at: Date.now(), current: url.searchParams.get("current") ?? "" });
    log(`server: ${url.pathname}${url.search} by ${who(req)} -> ${offer.version}`);
    const signature = offer.signature || readFileSync(`${newBundle}.sig`, "utf8").trim();
    return json({ version: offer.version, notes: "", pub_date: new Date().toISOString(), url: `https://${NAME}/api/desktop/download/${offer.version}/${name}`, signature });
  }
  // As the real one: the download itself is somewhere else.
  if (url.pathname.startsWith("/api/desktop/download/")) {
    res.writeHead(302, { location: `https://${NAME}/elsewhere/${name}`, "cache-control": "no-store" });
    return void res.end();
  }
  if (url.pathname.startsWith("/elsewhere/")) {
    const file = readFileSync(newBundle);
    const d = { at: Date.now(), end: 0, sent: 0, of: file.length, done: false };
    downloads.push(d);
    log(`server: download ${downloads.length} begins, ${file.length} bytes, by ${who(req)}`);
    res.writeHead(200, { "content-type": "application/octet-stream", "content-length": String(file.length) });
    for (let i = 0; i < file.length && !res.destroyed; i += 1 << 20) {
      const chunk = file.subarray(i, Math.min(i + (1 << 20), file.length));
      res.write(chunk);
      while (!res.destroyed && res.writableNeedDrain) await sleep(5);
      d.sent += chunk.length;
    }
    res.end();
    d.end = Date.now();
    d.done = d.sent === d.of;
    log(`server: download ${downloads.length} ended, ${d.sent} of ${d.of} bytes in ${d.end - d.at} ms`);
    return;
  }
  log(`server: ${req.method} ${url.pathname} by ${who(req)} -> 404`);
  res.writeHead(404, { "access-control-allow-origin": "*" });
  res.end();
});
/** In front of it: who opened a connection and went away without a request refused the certificate. */
const door = net.createServer((socket) => {
  doors.opened++;
  const inside = net.connect(8443, "127.0.0.1");
  for (const s of [socket, inside]) s.on("error", () => {});
  socket.pipe(inside).pipe(socket);
  socket.on("close", () => inside.destroy());
  inside.on("close", () => socket.destroy());
});

/**
 * WebKit also asks DNS for the name's HTTPS record, which carries the server's addresses and goes past the hosts file:
 * the name has a resolver of its own here, with one address and no such record.
 */
const names = dgram.createSocket("udp4", (q, from) => {
  let end = 12;
  while (q[end]) end += q[end] + 1;
  const [type, question] = [q.readUInt16BE(end + 1), q.subarray(12, end + 5)];
  if (!asksOf.has(type)) log(`name server: asked for a record of type ${type}`);
  asksOf.add(type);
  const head = Buffer.from([q[0], q[1], 0x85, 0x80, 0, 1, 0, type === 1 ? 1 : 0, 0, 0, 0, 0]);
  const address = Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 5, 0, 4, 127, 0, 0, 1]);
  names.send(Buffer.concat([head, question, ...(type === 1 ? [address] : [])]), from.port, from.address);
});
const asksOf = new Set<number>();
/** The real server's addresses are closed to this machine, whatever way a program found them. */
async function closeTheReal() {
  const at = mac
    ? ["A", "AAAA"].flatMap((t) => sh(["dig", "+short", NAME, t]).split("\n"))
    : (await ps(`(Resolve-DnsName ${NAME} -Type A_AAAA).IPAddress`)).split(/\r?\n/);
  const list = at.map((a) => a.trim()).filter((a) => net.isIP(a));
  if (!list.length) throw new Error(`no address for ${NAME}`);
  if (mac) {
    writeFileSync("pf.conf", `block return out quick to { ${list.join(" ")} }\n`);
    sh(["sudo", "pfctl", "-e", "-f", "pf.conf"]);
  } else await ps(`New-NetFirewallRule -DisplayName 'the real server' -Direction Outbound -Action Block -RemoteAddress ${list.join(",")} | Out-Null`);
  const reached = await new Promise<boolean>((done) => {
    const s = net.connect({ port: 443, host: list.find((a) => net.isIPv4(a)), timeout: 5000 });
    for (const [event, yes] of [["connect", true], ["error", false], ["timeout", false]] as const) s.on(event, () => (done(yes), s.destroy()));
  });
  if (reached) throw new Error("the real server still answers");
  log(`the real server's ${list.length} addresses are closed to this machine`);
}

/** The name leads here: nothing on this machine reaches the real server from now on. */
async function takeTheName() {
  await closeTheReal();
  if (mac) {
    await new Promise<void>((done) => names.bind(5399, "127.0.0.1", () => done()));
    writeFileSync("resolver", "nameserver 127.0.0.1\nport 5399\n");
    sh(["sudo", "mkdir", "-p", "/etc/resolver"]);
    sh(["sudo", "cp", "resolver", `/etc/resolver/${NAME}`]);
  }
  const hosts = mac ? "/etc/hosts" : "C:\\Windows\\System32\\drivers\\etc\\hosts";
  const lines = `\n127.0.0.1 ${NAME}\n::1 ${NAME}\n`;
  if (mac) {
    writeFileSync(join(seen, "hosts"), readFileSync(hosts, "utf8") + lines);
    sh(["sudo", "cp", join(seen, "hosts"), hosts], false);
    rmSync(join(seen, "hosts"));
    sh(["sudo", "dscacheutil", "-flushcache"]);
    sh(["sudo", "killall", "-HUP", "mDNSResponder"]);
  } else {
    appendFileSync(hosts, lines.replaceAll("\n", "\r\n"));
    sh(["ipconfig", "/flushdns"]);
  }
  await new Promise<void>((done) => updates.listen(8443, "127.0.0.1", () => done()));
  // Every address: macOS lets anyone open this port only so.
  await new Promise<void>((done) => door.listen(443, "0.0.0.0", () => done()));
  const answer = await later(["curl", "-sk", "--max-time", "10", `https://${NAME}/whose`]);
  if (answer !== "the test's own server") throw new Error(`${NAME} is not this machine: ${answer.slice(0, 80)}`);
  log(`${NAME} is this machine`);
}
function trustIt() {
  if (mac) sh(["sudo", "security", "add-trusted-cert", "-d", "-r", "trustRoot", "-k", "/Library/Keychains/System.keychain", resolve("tls/ca.pem")], false);
  else sh(["certutil", "-addstore", "-f", "Root", resolve("tls/ca.pem")], false);
  log("the test's root certificate is in this system's own store");
}

// ───────────── the page the window shows ─────────────

const page = { cuts: false as boolean, ask: "" };
interface Beat { at: number; signIn: string; version: string; path: string; visible: string; focus: boolean; hour: string; kept: string }
const beats: Beat[] = [];
interface Said { k: string; at: number; path?: string }
const said: Said[] = [];
const listeners = new Set<http.ServerResponse>();
/** The page asks the app for this, wherever the window is. */
const tell = (ask: Record<string, unknown>) => {
  log(`to the page (${listeners.size}): ${JSON.stringify(ask)}`);
  for (const l of listeners) l.write(`data: ${JSON.stringify({ ask })}\n\n`);
};
/** The sign-in, as the server gives it: a cookie no page reads, given once. Lost, it would be missing. */
const SIGN_IN = `fake-sign-in-${Date.now()}`;
let given = false;
const HTML = `<!doctype html><meta charset="utf-8"><title>Test page</title>
<body style="font:20px system-ui;padding:80px;background:#fff"><h1>Test page</h1><p id="v"></p><textarea id="t"></textarea><script>
let cuts = ${page.cuts};
window.__agentesReloadCuts = () => cuts;
const app = window.__agentesDesktop ?? {}, tauri = window.__TAURI_INTERNALS__;
if (!localStorage.kept) { localStorage.kept = Date.now(); document.cookie = "kept=" + localStorage.kept + "; max-age=31536000; path=/"; }
if (location.pathname === "/") history.replaceState(null, "", "${PAGE}");
const ready = () => tauri?.invoke("page_ready", { site: true, frame: true }).catch(() => {});
ready(); requestAnimationFrame(ready);
document.getElementById("v").textContent = "version " + app.version;
const say = (o) => fetch("/say", { method: "POST", keepalive: true, body: JSON.stringify(o) }).catch(() => {});
const where = () => say({ k: "at", path: location.pathname });
window.__agentesNavigate = (p) => { history.pushState(null, "", p); where(); };
where();
const from = new EventSource("/events");
from.onopen = () => say({ k: "listens" });
from.onmessage = (m) => { const { ask } = JSON.parse(m.data); tauri.invoke("this_mac", { request: ask }).then(() => say({ k: "asked", kind: ask.kind, answer: "ok" }), (e) => say({ k: "asked", kind: ask.kind, answer: String(e) })); };
const beat = async () => {
  try {
    const r = await (await fetch("/beat", { method: "POST", body: JSON.stringify({ version: app.version, path: location.pathname, visible: document.visibilityState, focus: document.hasFocus(), hour: new Date().toTimeString().slice(0, 5), kept: localStorage.kept + " " + document.cookie }) })).json();
    cuts = r.cuts;
    if (r.ask === "settings") tauri.invoke("this_mac", { request: { kind: "settings", section: "overview", focus: "updates" } }).catch((e) => fetch("/say", { method: "POST", body: String(e) }));
  } catch {}
};
beat(); setInterval(beat, 1000);
</script>`;
const site = http.createServer(async (req, res) => {
  let body = "";
  for await (const c of req) body += c;
  if (req.url === "/beat") {
    const b = { at: Date.now(), signIn: req.headers.cookie?.match(/better-auth\.session_token=([^;]+)/)?.[1] ?? "none", ...JSON.parse(body) } as Beat;
    if (b.version === NEW && newProgram()) b.version = RUNS;
    const prev = beats.at(-1);
    beats.push(b);
    if (!prev || prev.version !== b.version || prev.path !== b.path || prev.visible !== b.visible || prev.focus !== b.focus)
      log(`page: version ${b.version} at ${b.path}, ${b.visible}, focus ${b.focus}, ${b.hour} on its clock`);
    const ask = page.ask;
    page.ask = "";
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ cuts: page.cuts, ask }));
  }
  if (req.url === "/say") {
    log(`page: ${body}`);
    if (body.startsWith("{")) said.push({ ...JSON.parse(body), at: Date.now() });
    return res.end();
  }
  if (req.url === "/events") {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
    res.write(": here\n\n");
    listeners.add(res);
    return void req.socket.on("close", () => listeners.delete(res));
  }
  if (req.url?.startsWith("/api/")) {
    res.writeHead(404, { "content-type": "application/json" });
    return res.end("{}");
  }
  log(`page: ${req.url} loads`);
  res.writeHead(200, { "content-type": "text/html", "cache-control": "no-store", ...(given ? {} : { "set-cookie": `better-auth.session_token=${SIGN_IN}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000` }) });
  given = true;
  res.end(HTML);
});

// ───────────── this system ─────────────

const APP = mac ? "/Applications/agentes.chat.app" : join(process.env.LOCALAPPDATA ?? "", "agentes.chat");
const config = mac ? join(home, "Library/Application Support", ID) : join(process.env.APPDATA ?? "", ID);
const tool = mac ? [join(seen, "mac")] : ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(here, "win.ps1")];
/** Never waited on in place: the pages and the app's update are answered meanwhile, by this same program. */
const act = (...a: string[]) => later([...tool, ...a]);
let exe = "";

interface Win { owner: string; pid: number; layer: number; size: string; title: string; min?: boolean }
interface Row { t: number; front: string; frontPid: number; windows: Win[]; idle: number; typed: number }
const rows: Row[] = [];
interface Proc { pid: number; name: string }
const procs: { at: number; mains: number[]; others: string[]; runners: number[] }[] = [];

const listing = mac ? ["ps", "-axo", "pid=,comm="] : ["tasklist", "/FO", "CSV", "/NH"];
const parsed = (out: string): Proc[] =>
  out
    .split(/\r?\n/)
    .map((l) => (mac ? l.trim().match(/^(?<pid>\d+)\s+(?<name>.*)$/) : l.match(/^"(?<name>[^"]*)","(?<pid>\d+)"/))?.groups)
    .filter((g) => g !== undefined)
    .map((g) => ({ pid: Number(g.pid), name: g.name ?? "" }));
const processes = () => parsed(sh(listing));
const owner = () => (mac ? "agentes.chat" : (exe.split("\\").pop() ?? "").replace(/\.exe$/i, ""));
const isMain = (p: Proc) => (mac ? p.name === exe : p.name.toLowerCase() === exe.split("\\").pop()?.toLowerCase());
/** The runner's file: of the installed app, or of the new build as it came. */
const runnerOf = (app: string) => (mac ? join(app, "Contents/MacOS/agentes-runner") : join(app, "agentes-runner.exe"));
const unpacked = mac ? "builds/unpacked/agentes.chat.app" : "builds/unpacked";
let newExe = "";
let oldRunner = "";
let read = { is: "", same: false };
/** Whether the program installed now is the new build's, by its bytes. */
function newProgram(): boolean {
  try {
    const s = statSync(exe);
    const is = `${s.mtimeMs} ${s.size}`;
    if (is !== read.is) read = { is, same: sha(exe) === newExe };
    return read.same;
  } catch {
    return false;
  }
}
const mains = () => processes().filter(isMain).map((p) => p.pid);
const ofApp = (p: Proc) => (mac ? p.name.startsWith(APP) : /^(agentes-runner|agent-browser|agent-desktop)|setup|install|^Un_/i.test(p.name) && !/^TrustedInstaller/i.test(p.name));
const shot = async (name: string) => {
  const to = join(seen, `${name}.png`);
  if (mac) sh(["screencapture", "-x", to]);
  else await act("shot", to);
};
const UNINSTALL = "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall";
const RUN = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const agent = join(home, "Library/LaunchAgents/agentes.chat.plist");
const launchd = `gui/${process.getuid?.() ?? 0}`;

/** The released app says `to` instead of its own number: two instructions of each processor's code, nothing else. */
function renumber(file: string, from: string, to: string) {
  const b = readFileSync(file);
  const [a, z] = [from.slice(0, 4), from.slice(4)];
  const y = to.slice(4);
  const at: string[] = [];
  const put = (p: number, bytes: Buffer) => {
    bytes.copy(b, p);
    at.push(p.toString(16));
  };
  for (const kind of ["latin1", "utf16le"] as const)
    for (let p = b.indexOf(from, 0, kind); p >= 0; p = b.indexOf(from, p + 1, kind)) put(p, Buffer.from(to, kind));
  // x86-64: `mov dword, "0.9."` with `mov word, "26"` beside it.
  for (let p = b.indexOf(a, 0, "latin1"); p >= 0; p = b.indexOf(a, p + 1, "latin1")) {
    if (!b.subarray(p - 8, p).includes(0xc7) && !b.subarray(p - 8, p).includes(0xb8)) continue;
    const near = b.subarray(p - 24, p + 28).indexOf(z, 0, "latin1");
    if (near >= 0) put(p - 24 + near, Buffer.from(y, "latin1"));
  }
  // Apple silicon: `movk wN, "9."` with `mov wM, "26"` within a few instructions.
  if (mac) {
    const arm = Array.from({ length: b.readUInt32BE(4) }, (_, i) => 8 + i * 20).find((o) => b.readUInt32BE(o) === 0x0100000c) ?? 0;
    const [start, size] = [b.readUInt32BE(arm + 8), b.readUInt32BE(arm + 12)];
    const word = (s: string) => Buffer.from(s, "latin1").readUInt16LE();
    const code = (p: number) => (b.readUInt32LE(p) & ~0x1f) >>> 0;
    const movk = (0x72a00000 | (word(a.slice(2)) << 5)) >>> 0;
    const mov = (s: string) => (0x52800000 | (word(s) << 5)) >>> 0;
    for (let p = start; p < start + size; p += 4) {
      if (code(p) !== movk) continue;
      for (let q = p - 32; q <= p + 32; q += 4)
        if (code(q) === mov(z)) {
          const w = Buffer.alloc(4);
          w.writeUInt32LE((mov(y) | (b.readUInt32LE(q) & 0x1f)) >>> 0);
          put(q, w);
        }
    }
  }
  writeFileSync(file, b);
  log(`${from} says ${to}: ${at.length} places changed in ${file.split(/[\\/]/).pop()} (${at.join(" ")})`);
}

async function prepare() {
  await takeTheName();
  if (mac) {
    sh(["swiftc", "-O", "-o", join(seen, "mac"), join(here, "mac.swift")], false);
    log(`accessibility for the test's tool: ${await act("trusted")}`);
    sh(["tar", "-xzf", oldBundle, "-C", "/Applications"], false);
    mkdirSync("builds/unpacked");
    sh(["tar", "-xzf", newBundle, "-C", "builds/unpacked"], false);
    exe = join(APP, "Contents/MacOS", sh(["plutil", "-extract", "CFBundleExecutable", "raw", join(APP, "Contents/Info.plist")]));
    if (RENUMBERED) {
      renumber(exe, OLD_FILE, OLD);
      sh(["plutil", "-replace", "CFBundleShortVersionString", "-string", OLD, join(APP, "Contents/Info.plist")]);
      sh(["codesign", "--force", "-s", "-", "--preserve-metadata=identifier,entitlements,flags", APP], false);
    }
    identity("the older", APP);
  } else {
    // As the person who double-clicks it gets: for this user, in their own programs folder.
    sh([oldBundle, "/S"], false);
    const main = readdirSync(APP).find((f) => f.endsWith(".exe") && !/^(agentes-runner|agent-browser|agent-desktop|uninstall)/i.test(f));
    exe = join(APP, main ?? "missing.exe");
    if (RENUMBERED) {
      renumber(exe, OLD_FILE, OLD);
      sh(["reg", "add", `HKCU\\${UNINSTALL}\\agentes.chat`, "/v", "DisplayVersion", "/t", "REG_SZ", "/d", OLD, "/f"], false);
    }
    sh(["7z", "x", "-y", `-o${resolve("builds/unpacked")}`, newBundle]);
  }
  newExe = sha(join(unpacked, relative(APP, exe)));
  oldRunner = sha(runnerOf(APP));
  log(`installed ${OLD} (from the released ${OLD_FILE}) at ${exe}, ${sha(exe)}; the new build is ${NEW}, signed: ${Buffer.from(readFileSync(`${newBundle}.sig`, "utf8"), "base64").toString().split("\n")[2]}`);
  mkdirSync(config, { recursive: true });
  writeFileSync(join(config, "servers.json"), JSON.stringify({ current: SITE, servers: [SITE] }));
  // This computer works for a workspace: its runner runs beside the app, and must stop and come back with it.
  const org = join(home, ".agentes-runner/orgs/acme");
  mkdirSync(org, { recursive: true });
  writeFileSync(join(org, "made-by"), ID);
  writeFileSync(
    join(org, "config.json"),
    JSON.stringify({ server: SITE, machineId: "machine-test", name: "Test", token: "agm_not-a-real-token", workspace: join(home, "agentes-test"), exec: true, managedBy: "desktop", orgId: "acme", orgName: "Acme" }),
  );
  if (NOTICES) await noticesOn();
  const probe = Bun.spawn([...tool, "probe", join(seen, "typing")], { stdout: "pipe", stderr: "inherit" });
  void (async () => {
    let rest = "";
    let last = "";
    for await (const chunk of probe.stdout) {
      const lines = (rest + new TextDecoder().decode(chunk)).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines.filter((l) => l.startsWith("{"))) {
        const row = JSON.parse(line) as Row;
        if (!Array.isArray(row.windows)) row.windows = row.windows ? [row.windows] : [];
        // Windows: tao's and the single instance's own, of no use to anybody's eyes.
        row.windows = row.windows.filter((w) => w.size !== "16x16");
        rows.push(row);
        appendFileSync(join(seen, "probe.jsonl"), `${line.trim()}\n`);
        const text = `front ${row.front || "none"}; windows ${row.windows.map((w) => `${w.owner}${w.layer ? `@${w.layer}` : ""}${w.min ? " (minimized)" : ""}`).join(", ")}`;
        if (text !== last) log(`screen: ${text}`);
        last = text;
      }
    }
  })();
  void (async () => {
    for (;;) {
      const all = parsed(await later(listing));
      const now = { at: Date.now(), mains: all.filter(isMain).map((p) => p.pid), others: all.filter((p) => ofApp(p) && !isMain(p)).map((p) => p.name.split(/[\\/]/).pop() ?? ""), runners: all.filter((p) => ofApp(p) && /agentes-runner(\.exe)?$/.test(p.name)).map((p) => p.pid) };
      const prev = procs.at(-1);
      if (JSON.stringify([prev?.mains, prev?.others.sort()]) !== JSON.stringify([now.mains, now.others.sort()]))
        log(`processes: app ${now.mains.join(" ") || "none"}; ${now.others.join(" ")}`);
      procs.push(now);
      await sleep(1000);
    }
  })();
}

/** macOS: who the system takes the app for. A permission is kept with the requirement it was given to. */
function identity(what: string, app: string): string {
  const said = sh(["codesign", "-dvv", "-r-", app]);
  const requirement = said.split("\n").find((l) => l.includes("designated =>"))?.replace(/^.*designated =>\s*/, "") ?? "";
  log(`${what} app's signature: ${said.split("\n").filter((l) => /^(Identifier|Signature|Authority|TeamIdentifier)|flags=/.test(l)).join("; ")}; requirement: ${requirement}`);
  return requirement;
}

async function localHour(hour: number) {
  if (mac) {
    let off = hour - new Date().getUTCHours();
    if (off > 12) off -= 24;
    if (off < -11) off += 24;
    const zone = `Etc/GMT${off > 0 ? `-${off}` : off < 0 ? `+${-off}` : ""}`;
    sh(["sudo", "ln", "-sf", `/var/db/timezone/zoneinfo/${zone}`, "/etc/localtime"], false);
    log(`time zone ${zone}: ${sh(["date", "+%H:%M"])}`);
  } else log(`time zone ${await act("hour", String(hour))}`);
}

/** As the system does at login: launchd on a Mac, with the file the app's own switch writes; the Run key's line on Windows. */
function writeAgent() {
  mkdirSync(join(home, "Library/LaunchAgents"), { recursive: true });
  writeFileSync(
    agent,
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key><string>agentes.chat</string>
<key>ProgramArguments</key><array><string>${exe}</string><string>--autostart</string></array>
<key>RunAtLoad</key><true/></dict></plist>`,
  );
}
function openAtLogin() {
  log("the app opens at login");
  if (!mac) return launch(exe, "--autostart");
  sh(["launchctl", "bootstrap", launchd, agent], false);
}
function openByHand() {
  log("a person opens the app");
  if (mac) sh(["open", APP], false);
  else launch(exe);
}
/** The session ends: the app is asked to quit, and finishes what it was writing. */
async function logout() {
  log("the session ends");
  if (mac) sh(["osascript", "-e", `tell application id "${ID}" to quit`]);
  else await Promise.race([command("quit_app"), sleep(5000)]);
  await until("the app quits", 40_000, () => mains().length === 0);
  for (const pid of mains()) sh(mac ? ["kill", "-9", String(pid)] : ["taskkill", "/F", "/T", "/PID", String(pid)], false);
  await sleep(3000);
}
async function answerSystem(words: string): Promise<boolean> {
  const asks = rows.at(-1)?.windows.find((w) => w.owner === "UserNotificationCenter");
  return !!asks && (await act("press", String(asks.pid), words)).startsWith("pressed");
}

type State = "shown" | "minimized" | "closed" | "gone";
async function windowState(pid = mains()[0]): Promise<State> {
  if (!pid) return "gone";
  const mine = (rows.at(-1)?.windows ?? []).filter((w) => w.pid === pid && w.layer === 0);
  if (mine.some((w) => !w.min)) return "shown";
  if (mine.length) return "minimized";
  if (!mac) return "closed";
  const list = JSON.parse((await act("windows", String(pid))) || "[]") as { minimized: boolean }[];
  return list.some((w) => w.minimized) ? "minimized" : "closed";
}
const size = () => rows.at(-1)?.windows.find((w) => w.owner === owner() && w.layer === 0)?.size ?? "none";
const beatOf = (version: string, after: number) => beats.find((b) => b.version === version && b.at > after);
/** The page of `version` answered in the last seconds (a page out of sight may run its timers once a minute). */
const fresh = (version: string) => beats.at(-1)?.version === version && Date.now() - (beats.at(-1)?.at ?? 0) < 75_000;

// ───────────── the app's own windows ─────────────

/** Runs a line in the app's own pages until one answers, through WebView2's debugging port. */
async function inPages(js: string): Promise<string> {
  const list = (await fetch("http://127.0.0.1:9222/json/list").then((r) => r.json()).catch(() => [])) as { url: string; webSocketDebuggerUrl: string }[];
  for (const t of list.filter((t) => !t.url.startsWith(SITE))) {
    const v = await new Promise<string>((done) => {
      const ws = new WebSocket(t.webSocketDebuggerUrl);
      const end = (s: string) => (done(s), ws.close());
      setTimeout(() => end(""), 60_000);
      ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: js, awaitPromise: true } }));
      ws.onmessage = (m) => end(String(JSON.parse(String(m.data)).result?.result?.value ?? ""));
      ws.onerror = () => end("");
    });
    if (v) return v;
  }
  return "";
}
/** One of the app's own commands, from the first of its pages that may ask for it. */
const command = (name: string, args = "{}") =>
  inPages(`window.__TAURI_INTERNALS__ ? window.__TAURI_INTERNALS__.invoke("${name}", ${args}).then((v) => "answer: " + JSON.stringify(v), (e) => /not allowed/i.test(String(e)) ? "" : "error: " + e) : ""`);
async function clickInLayer(pid: string, words: string): Promise<boolean> {
  const at = await inPages(`(() => { const b = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === ${JSON.stringify(words)}); if (!b) return ""; b.scrollIntoView({ block: "center" }); const r = b.getBoundingClientRect(); return JSON.stringify([(r.x + r.width / 2) * devicePixelRatio, (r.y + r.height / 2) * devicePixelRatio].map(Math.round)); })()`);
  if (!at) return false;
  const [x, y] = JSON.parse(at);
  log(await act("click", pid, String(x), String(y)));
  return true;
}
const press = async (words: string) => {
  const pid = String(mains()[0]);
  return mac ? (await act("press", pid, words)).startsWith("pressed") : clickInLayer(pid, words);
};
const shows = async (words: string) =>
  mac ? (await act("find", String(mains()[0]), words)) === "found" : !!(await inPages(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === ${JSON.stringify(words)}) ? "yes" : ""`));

const preference = () => inPages(`location.origin === "http://tauri.localhost" ? String(localStorage["${PREF}"]) : ""`);
/** The person opens the settings' updates and presses "Check now" (0.9.26 looks only when asked there), then the update. */
async function pressUpdate() {
  await openSettings();
  const from = Date.now();
  const first = await until("the settings' button", 60_000, async () => {
    if (await press("Update and reopen")) return "Update and reopen";
    return (await press("Check now")) && "Check now";
  });
  log(`the settings showed ${first} first`);
  if (first === "Check now") {
    await until("the update offered", 60_000, () => shows("Update and reopen"));
    await shot("offered");
  }
  const pressed = first === "Update and reopen" || (await until("Update and reopen", 30_000, () => press("Update and reopen")));
  check(!!pressed, "Update and reopen pressed");
  return from;
}
async function openSettings() {
  await until("the page's own check", 60_000, () => asked.latest.length > 0);
  check(/the page/.test(asked.latest.at(-1)?.who ?? ""), `the app's own check came to this server (${asked.latest.length} times)`);
  openByHand();
  await sleep(6000);
  if (!mac) log(`the preference now: ${await preference()}`);
  page.ask = "settings";
  await sleep(6000);
}

// ───────────── what must be the same after as before ─────────────

/** One that leaves the page's notifications on, where the test looks at them. */
const [PREF, CHOICE] = NOTICES ? ["agentes.desktop.notifyBrowser", "true"] : ["agentes.desktop.notifySite", "false"];
/** A Mac's own pages keep their preferences in WebKit's file; read and written while the app is closed. */
function webkit(sql: string): string {
  const root = join(home, "Library/WebKit", ID);
  const files = sh(["find", root, "-name", "localstorage.sqlite3"]).split("\n").filter(Boolean);
  const own = files.find((f) => sh(["sqlite3", f, "SELECT count(*) FROM ItemTable WHERE key LIKE 'agentes.desktop.%'"]) !== "0");
  return own ? sh(["sqlite3", own, sql]) : `no file of the app's own pages (${files.length} files)`;
}
const utf16 = (s: string) => Buffer.from(s, "utf16le").toString("hex").toUpperCase();
/** A person's own choices, made in the older version: a preference, open at login on. */
async function choose() {
  if (mac) {
    log(`a preference set: ${webkit(`INSERT OR REPLACE INTO ItemTable(key, value) VALUES('${PREF}', X'${utf16(CHOICE)}'); SELECT hex(value) FROM ItemTable WHERE key = '${PREF}'`)}`);
    return writeAgent();
  }
  log(`a preference set: ${await inPages(`location.origin === "http://tauri.localhost" ? (localStorage["${PREF}"] = "${CHOICE}") : ""`)}`);
  log(`open at login switched on: ${await command("autostart_set", "{ on: true }")}`);
}
const files = (root: string) =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => relative(root, join(f.parentPath, f.name)));
async function facts() {
  const read = (f: string) => (existsSync(f) ? readFileSync(f, "utf8") : "missing");
  const f: Record<string, string> = {
    servers: read(join(config, "servers.json")),
    "the computer's pairing": createHash("sha256").update(read(join(home, ".agentes-runner/orgs/acme/config.json"))).digest("hex").slice(0, 16),
    "whose pairing": read(join(home, ".agentes-runner/orgs/acme/made-by")),
    "open at login": mac
      ? ["ProgramArguments.0", "ProgramArguments.1", "RunAtLoad"].map((k) => sh(["plutil", "-extract", k, "raw", agent])).join(" ")
      : ["HKCU", "HKLM"].flatMap((root) => Bun.spawnSync(["reg", "query", `${root}\\${RUN}`]).stdout.toString().split(/\r?\n/)).filter((l) => /agentes/i.test(l)).join(" ").trim(),
    "the page's own storage and cookie": beats.at(-1)?.kept ?? "none",
    "the sign-in (the server's cookie)": beats.at(-1)?.signIn ?? "none",
  };
  if (mac) return f;
  f.preference = await preference();
  f.shortcuts = await ps(`$s = New-Object -ComObject WScript.Shell; Get-ChildItem $env:APPDATA\\Microsoft\\Windows\\'Start Menu', ([Environment]::GetFolderPath('Desktop')) -Recurse -Filter *agentes*.lnk | Sort-Object FullName | ForEach-Object { "$($_.Name) -> $($s.CreateShortcut($_.FullName).TargetPath)" }`);
  return f;
}
const installedApps = () =>
  ps(`Get-ChildItem 'HKCU:\\${UNINSTALL}', 'HKLM:\\${UNINSTALL}', 'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall' -ErrorAction SilentlyContinue | Get-ItemProperty | Where-Object { "$($_.DisplayName) $($_.InstallLocation)" -match 'agentes' } | ForEach-Object { "$($_.DisplayName) $($_.DisplayVersion) $($_.InstallLocation)" }`);

// ───────────── notifications, as the system shows them ─────────────

const waiting: ((answer: string) => void)[] = [];
let helper: { stdin: { write(s: string): unknown; flush(): unknown } };
/** One action of the second tool (notices.swift, notices.ps1), a line each way. */
function nc(...a: (string | number)[]): Promise<string> {
  const answer = new Promise<string>((done) => waiting.push(done));
  helper.stdin.write(`${a.join(" ")}\n`);
  helper.stdin.flush();
  return answer;
}
async function lines(from: ReadableStream<Uint8Array>, each: (line: string) => void) {
  let rest = "";
  const text = new TextDecoder();
  for await (const chunk of from) {
    const all = (rest + text.decode(chunk, { stream: true })).split("\n");
    rest = all.pop() ?? "";
    for (const line of all) each(line.trim());
  }
}
const ncPid = () => Number(sh(["bash", "-c", "pgrep -x NotificationCenter | head -1"])) || 0;
/** macOS's own words when it refuses the app's notifications. */
const refusals: number[] = [];
let clockAhead = false;
async function noticesOn() {
  if (mac) {
    // GitHub's Macs come with what draws notifications turned off.
    sh(["launchctl", "load", "-w", "/System/Library/LaunchAgents/com.apple.notificationcenterui.plist"], false);
    await until("Notification Center", 20_000, () => ncPid());
    sh(["swiftc", "-O", "-o", join(seen, "notices"), join(here, "notices.swift")]);
    void lines(
      Bun.spawn(["log", "stream", "--level", "debug", "--style", "compact", "--predicate", `(process == "usernoted" OR process == "NotificationCenter" OR subsystem BEGINSWITH "com.apple.unc") AND eventMessage CONTAINS "${ID}"`], { stdout: "pipe", stderr: "inherit" }).stdout,
      (line) => {
        appendFileSync(join(seen, "system.log"), `${line}\n`);
        if (!/Denying message|can't mix|Legacy client/.test(line)) return;
        refusals.push(Date.now());
        log(`macOS: ${line.slice(0, 300)}`);
      },
    );
  }
  const p = Bun.spawn(mac ? [join(seen, "notices"), "serve"] : ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(here, "notices.ps1"), "serve"], { stdin: "pipe", stdout: "pipe", stderr: "inherit" });
  helper = p;
  void lines(p.stdout, (l) => void (l.startsWith("= ") && waiting.shift()?.(l.slice(2))));
  if (mac) return;
  log(`Windows' word on notifications: ${await nc("mode")}; the foreground lock as a person's has it: ${await nc("lock")}`);
  if (/state 6/.test(await nc("mode"))) {
    // Windows holds notifications back in a new user's first hour.
    // Neither Windows nor its host sets the clock right again meanwhile.
    log(await ps("Get-Service w32time, vmictimesync -ErrorAction SilentlyContinue | ForEach-Object { Set-Service $_.Name -StartupType Disabled; Stop-Service $_.Name -Force; \"$($_.Name) $((Get-Service $_.Name).Status)\" }"));
    log(`the clock 2 hours on: ${await nc("clock", 2)}`);
    clockAhead = true;
    await sleep(90_000);
  }
  if (!/state 5, mode Unrestricted/.test(await nc("mode"))) {
    log(`Do Not Disturb off, in Settings: ${await nc("dnd", "off")}`);
    await ps("Stop-Process -Name SystemSettings -Force -ErrorAction SilentlyContinue");
  }
  log(`Windows' word on notifications: ${await nc("mode")}`);
}

interface Shown { text: string; frame: number[] }
/** The notifications on screen now, as accessibility reads them. */
async function onScreen(): Promise<Shown[]> {
  if (!mac) {
    const said = await nc("toasts");
    if (said.startsWith("[")) return JSON.parse(said);
    log(`toasts: ${said}`);
    return [];
  }
  const pid = ncPid();
  const els = pid ? (JSON.parse(await nc("dump", pid)) as { sub?: string; title?: string; about?: string; value?: string; frame: number[] }[]) : [];
  return els.filter((e) => e.sub?.startsWith("AXNotificationCenter")).map((e) => ({ text: [e.title, e.about, e.value].filter(Boolean).join(" | "), frame: e.frame }));
}
const texts = async () => (await onScreen()).map((s) => `"${s.text.slice(0, 120)}"`).join(", ") || "none";
const QUESTION = "Notifications may include";
async function clear() {
  if (!mac) return void (await until("the notifications gone", 20_000, async () => (await onScreen()).length === 0));
  for (let i = 0; i < 8; i++) {
    const [s] = await onScreen();
    if (!s) return;
    await nc("do", ncPid(), `${s.text.split(",")[0]} :: Name:Close`);
    await sleep(700);
  }
}
const frontIsOurs = () => rows.at(-1)?.frontPid === mains()[0];
const frontIsOther = () => /^(textedit|notepad)$/i.test(rows.at(-1)?.front ?? "");
/** Another app in use. */
async function other() {
  const file = join(seen, "typed.txt");
  if (!existsSync(file)) writeFileSync(file, "");
  if (mac) sh(["open", "-a", "TextEdit", file]);
  else launch("notepad", file);
  await until("the editor in front", 20_000, frontIsOther);
  await sleep(1500);
}
async function away(was: "closed" | "minimized" | "behind") {
  openByHand();
  await until("our window", 15_000, async () => frontIsOurs() && (await windowState()) === "shown");
  await sleep(1500);
  if (was === "minimized") await act("minimize", String(mains()[0]));
  if (was === "closed") await act("close", String(mains()[0]));
  await sleep(1500);
  await other();
  await clear();
  // Off the notifications: under the pointer one stays, and the next is held back.
  await nc("move", 400, 620);
  const is = await windowState();
  check(is === (was === "behind" ? "shown" : was) && frontIsOther(), `${was}: our window is ${is}, ${rows.at(-1)?.front} is in use`);
}
let sent = 0;
function notice() {
  const n = { title: `Message ${++sent}`, path: `/org/acme/c/c${sent}`, at: Date.now() };
  tell({ kind: "notify", title: n.title, body: "Ana: the draft is ready", path: n.path });
  return n;
}
const banner = (title: string) => until("", mac ? 6000 : 15_000, async () => (await onScreen()).find((s) => s.text.includes(title)));
const refused = (since: number) => `macOS refused ${refusals.filter((t) => t >= since).length} messages`;

/** A notification meanwhile, and one click on it. */
async function clicked(was: "closed" | "behind", first = false) {
  await away(was);
  const n = notice();
  const b = await banner(n.title);
  await sleep(500);
  await shot(`${was}-${n.title.replace(" ", "-")}-shown`);
  if (mac && first) check(!(await texts()).includes(QUESTION), `the permission given to ${OLD} still counts: macOS doesn't ask again`);
  const how = mac ? refused(n.at) : `kept by Windows: ${await nc("history", ID)}; ${await nc("mode")}`;
  if (!check(!!b, `${was}: the notification is on screen: ${b?.text ?? `no, there are ${await texts()}`} (${how})`) || !b) return;
  const at = Date.now();
  await nc("click", b.frame[0] + Math.round(b.frame[2] / 2), b.frame[1] + Math.round(b.frame[3] / 2));
  const there = await until("", 10_000, () => said.find((s) => s.at >= at && s.k === "at" && s.path === n.path));
  check(!!there, `${was}: one click on it opens its conversation (${there ? `${there.path}, ${there.at - at} ms after` : `at ${said.findLast((s) => s.k === "at")?.path}, wanted ${n.path}`})`);
  await until("", 6000, async () => frontIsOurs() && (await windowState()) === "shown");
  await sleep(1500);
  check(frontIsOurs() && (await windowState()) === "shown", `${was}: and our window is in front (${rows.at(-1)?.front})`);
  await shot(`${was}-${n.title.replace(" ", "-")}-clicked`);
  await nc("move", 400, 620);
}
/** A call rings while our window is away: it comes in front, without the keyboard, and goes back as the ring ends. */
async function rings(was: "closed" | "minimized") {
  await away(was);
  tell({ kind: "ring", state: "on" });
  const at = Date.now();
  const came = await until("", 8000, async () => (await windowState()) === "shown");
  const after = Date.now() - at;
  await sleep(1500);
  await shot(`${was}-ringing`);
  check(!!came && frontIsOther(), `${was}, a call rings: our window ${came ? `came within ${after} ms` : "did not come"}, ${rows.at(-1)?.front} keeps the keyboard`);
  tell({ kind: "ring", state: "over" });
  await until("", 8000, async () => (await windowState()) === was);
  check((await windowState()) === was, `${was}, the call rang out: our window is ${await windowState()} again`);
}
const whyNot = () => {
  const file = join(home, "Library/Logs", ID, "window.log");
  return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((l) => l.includes("macOS shows no notification")) : [];
};
/** After the person's no: nothing on screen, no question, and the app's log says the permission is why. */
async function never(when: string) {
  await other();
  await clear();
  const lines = whyNot().length;
  const n = notice();
  const asked = await until("", 7000, async () => (await texts()).includes(QUESTION));
  await shot(`said-no-${when.replaceAll(" ", "-")}`);
  check(!asked, `said no, ${when}: macOS doesn't ask again (on screen: ${await texts()})`);
  check(!(await texts()).includes(n.title), `said no, ${when}: nothing is shown`);
  const why = whyNot().slice(lines);
  check(why.length === 1 && why[0].includes("Denied"), `said no, ${when}: the app tried, and its log says why it isn't shown: ${why.join(" | ") || "nothing"}`);
}
/** The older version: the person answers macOS's question about its notifications. */
async function noticesBefore() {
  if (mac) {
    await clear();
    tell({ kind: "settings", section: "overview" });
    await sleep(6000);
    // Two rows have such a button: opening with the Mac, and below it macOS's permissions.
    log(`Turn on, the last: ${await act("presslast", String(mains()[0]), "Turn on")}`);
    const q = await until("macOS asks about the app's notifications", 15_000, async () => (await onScreen()).find((s) => s.text.includes(QUESTION)));
    await shot("the-question");
    const word = CASE === "said-no" ? "Don’t Allow" : "Allow";
    const answered = q ? await nc("do", ncPid(), `“agentes.chat” Notifications :: Name:${word}`) : "";
    check(answered.startsWith("Name:"), `${OLD}: macOS asks about notifications, answered ${word} (${answered.slice(0, 40) || "no question"})`);
    await sleep(1500);
  }
  if (CASE === "said-no") return;
  await away("behind");
  const n = notice();
  const b = await banner(n.title);
  await shot("the-older-version-notifies");
  if (mac) check(!b, `${OLD}: allowed, and still shows no notification, as released (on screen: ${await texts()}; ${refused(n.at)})`);
  else log(`${OLD}: on screen: ${b?.text ?? "nothing"}; kept by Windows: ${await nc("history", ID)}; ${await nc("mode")}`);
}
async function noticesAfter() {
  openByHand();
  await sleep(3000);
  // Out of the settings, which are over the page.
  if (mac) await nc("key", 53);
  else await act("esc");
  await sleep(2000);
  await shot("settings-left");
  if (CASE === "said-no") return never("after the update");
  await clicked("closed", true);
  await clicked("behind");
  await rings("closed");
  await rings("minimized");
}
const noticesAgain = () => (CASE === "said-no" ? never("opened again") : clicked("behind"));

// ───────────── the cases ─────────────

/** The older version as it has been here for a while: opened before, its choices made, closed with the last session. */
async function before(): Promise<Record<string, string>> {
  openByHand();
  await until("the first opening", 90_000, () => beats.length > 0);
  if (mac) await until("macOS asking about the network's devices", 30_000, () => answerSystem("Allow"));
  await sleep(10_000);
  check(beats.at(-1)?.version === OLD, `the older version says it is ${beats.at(-1)?.version}, wanted ${OLD}`);
  log(`its window is ${size()}`);
  if (NOTICES) await noticesBefore();
  if (!mac) await choose();
  const was = await facts();
  was["window's size"] = size();
  await logout();
  if (mac) {
    await choose();
    was["open at login"] = (await facts())["open at login"];
  }
  for (const [k, v] of Object.entries(was)) log(`before: ${k}: ${v}`);
  log("── the case begins ──");
  beats.length = asked.latest.length = asked.update.length = downloads.length = 0;
  return was;
}

/** From `from`: the new build runs alone and still there minutes later; and everything around it is as it was. */
async function becomesNew(from: number, within: number, was: Record<string, string>, want: { window: State; downloads: number }) {
  const old = procs.find((p) => p.at > from - 5000 && p.mains.length)?.mains[0];
  const oldPage = beats.findLast((b) => b.version === OLD);
  if (oldPage) [was["the page's own storage and cookie"], was["the sign-in (the server's cookie)"]] = [oldPage.kept, oldPage.signIn];
  const b = await until("the new build's page", within, () => beatOf(RUNS, from));
  const got = downloads.filter((d) => d.at > from);
  check(!!b, `the new build runs and its page answers (${beats.at(-1)?.version})${b ? `, ${Math.round((b.at - (got[0]?.at ?? from)) / 1000)} s after ${got.length ? "its download" : "the install"} began` : ""}`);
  if (!b) {
    await shot("no-new-build");
    return;
  }
  const sizeOf = (r: Row) => r.windows.find((w) => w.owner === owner() && w.layer === 0)?.size;
  const lastSize = rows.findLast((r) => r.t < (got[0]?.at ?? from) && sizeOf(r));
  if (lastSize) was["window's size"] = sizeOf(lastSize) ?? "none";
  const lost = procs.filter((p) => p.at > from && p.at < b.at && p.mains.length === 0);
  log(`the app was gone for about ${lost.length ? Math.round((lost.at(-1)!.at - lost[0].at) / 1000) + 1 : 0} s`);
  check(got.length === want.downloads && got.every((d) => d.done), `${got.length} whole download (${got.map((d) => `${d.sent}/${d.of}`).join(", ") || "none"})`);
  await sleep(10_000);
  await shot("just-after");
  const pid = mains()[0];
  check((await windowState(pid)) === want.window, `the window is ${await windowState(pid)}, wanted ${want.window}`);
  log(`in front: ${rows.at(-1)?.front}`);
  const during = rows.filter((r) => r.t > from);
  const installers = during.filter((r) => r.windows.some((w) => /setup|install/i.test(w.owner) || /setup|install/i.test(w.title)));
  log(`windows of an installer were on screen in ${installers.length} of ${during.length} looks; in front meanwhile: ${[...new Set(during.map((r) => r.front))].join(", ")}`);
  await sleep(2 * MIN);
  const since = procs.filter((p) => p.at > b.at + 3000);
  const pids = new Set(since.flatMap((p) => p.mains));
  check(pids.size === 1 && !pids.has(old ?? -1) && since.every((p) => p.mains.length === 1), `one instance for 2 minutes, a new process (${[...pids].join(" ")}, was ${old ?? "closed"})`);
  check(fresh(RUNS), `its page still answers as ${beats.at(-1)?.version}`);
  check(procs.at(-1)?.others.filter((n) => /^agentes-runner/.test(n)).length === 1, `the computer's runner is back, alone (${procs.at(-1)?.others.join(" ")})`);
  await newRunner(new Set(procs.filter((p) => !p.mains.includes(pid)).flatMap((p) => p.runners)));
  check(!procs.at(-1)?.others.some((n) => /setup|install|^Un_/i.test(n)) && !rows.at(-1)?.windows.some((w) => /setup|install/i.test(w.owner)), "no installer is left");
  if (mac) check(!during.some((r) => r.windows.some((w) => /UserNotificationCenter|SecurityAgent|CoreServicesUIAgent/.test(w.owner))), "macOS asked nothing");

  const now = await facts();
  if (want.window === "shown") now["window's size"] = size();
  for (const [k, v] of Object.entries(was)) if (k in now) check(now[k] === v && !/^(|missing|none)$/.test(v), `kept: ${k}: ${now[k].replaceAll(/\r?\n/g, " | ")}${now[k] === v ? "" : `, was ${v}`}`);
  await sameFiles();
  if (mac) sameApp();
  else {
    const apps = (await installedApps()).split(/\r?\n/);
    check(apps.length === 1 && apps[0].includes(` ${NEW} `), `one entry in the installed apps: ${apps.join(" | ")}`);
    log(`open at login, as the new version reads it: ${await command("autostart_get")}`);
  }
  const temp = os.tmpdir();
  const left = readdirSync(temp).filter((f) => /updater|installer|tauri_/i.test(f));
  check(left.length === 0, `nothing of the update is left in the temporary folder (${left.join(", ") || "nothing"})`);

  // The new version looks again: what the server offers is what it already is.
  const looks = asked.latest.length;
  await openSettings();
  await until("Check now", 30_000, () => press("Check now"));
  await until("the second look", 30_000, () => asked.latest.length > looks);
  await sleep(4000);
  await shot("second-look");
  check(asked.latest.length > looks && !(await shows("Update and reopen")), `a second look finds nothing newer (asked ${asked.latest.length - looks} times more, offered ${offer.version})`);
  if (!mac) check((await command("update_install")) === "answer: false", "the updater's own second look finds nothing to install");
  check(downloads.filter((d) => d.at > from).length === want.downloads, `nothing more was downloaded (${downloads.length} in all)`);
  await sleep(3000);
  if (NOTICES) await noticesAfter();
  keptOf = was;
  if (mac) {
    await logout();
    log("the app closed, to read its preferences");
    const value = webkit(`SELECT hex(value) FROM ItemTable WHERE key = '${PREF}'`);
    check(value === utf16(CHOICE), `kept: preference: ${value ? Buffer.from(value, "hex").toString("utf16le") : "none"}`);
  }
}

/** The computer's runner now: alone, none of the older version's processes, and the new build's own file. */
async function newRunner(older: Set<number>) {
  const now = procs.at(-1)?.runners ?? [];
  const file = mac ? sh(["ps", "-o", "comm=", "-p", String(now[0] ?? 0)]) : await ps(`(Get-Process -Id ${now[0] ?? 0}).Path`);
  const [is, built] = [existsSync(file) ? sha(file) : "none", sha(runnerOf(unpacked))];
  check(now.length === 1 && !older.has(now[0]) && is === built, `the runner was started again and is the new build's (process ${now.join(" ") || "none"}, before ${[...older].join(" ") || "none"}; ${file} is ${is}, the new build's ${built}, the older version's ${oldRunner})`);
}

let keptOf: Record<string, string> = {};
/** The app closed, and opened again by the person. */
async function again() {
  log("── the app is opened again ──");
  if (mains().length) await logout();
  const older = new Set(procs.flatMap((p) => [...p.mains, ...p.runners]));
  beats.length = 0;
  const from = Date.now();
  openByHand();
  const b = await until("the page", 90_000, () => beatOf(RUNS, from));
  check(!!b, `closed and opened again, it answers as ${beats.at(-1)?.version}`);
  if (!b) return;
  await until("its runner", 60_000, () => procs.at(-1)?.runners.some((p) => !older.has(p)));
  await sleep(15_000);
  const now = procs.at(-1);
  check(now?.mains.length === 1 && !older.has(now.mains[0]) && (await windowState()) === "shown", `one instance, a new process, its window ${await windowState()} (${now?.mains.join(" ")})`);
  await newRunner(older);
  const have = await facts();
  for (const [k, v] of Object.entries(keptOf)) if (k in have) check(have[k] === v, `kept, opened again: ${k}: ${have[k].replaceAll(/\r?\n/g, " | ")}${have[k] === v ? "" : `, was ${v}`}`);
  await shot("opened-again");
  if (NOTICES) await noticesAgain();
}

/** The installed app is the new build's files, all of them, and none of the older one's. */
async function sameFiles() {
  if (mac) {
    const diff = Bun.spawnSync(["diff", "-rq", "builds/unpacked/agentes.chat.app", APP]);
    check(diff.exitCode === 0, `the app on disk is the new build, file by file${diff.exitCode ? `: ${diff.stdout.toString().slice(0, 800)}` : ` (${files(APP).length} files)`}`);
    return check(Bun.spawnSync(["codesign", "--verify", "--deep", "--strict", APP]).exitCode === 0, "its signature is whole");
  }
  const wanted = new Map(files("builds/unpacked").filter((f) => !f.startsWith("$")).map((f) => [f, sha(join("builds/unpacked", f))]));
  const there = new Map(files(APP).map((f) => [f, sha(join(APP, f))]));
  const missing = [...wanted].filter(([f]) => !there.has(f)).map(([f]) => f);
  const other = [...wanted].filter(([f, h]) => there.has(f) && there.get(f) !== h).map(([f]) => f);
  const more = [...there.keys()].filter((f) => !wanted.has(f) && f !== "uninstall.exe");
  writeFileSync(join(seen, "left-over.txt"), more.join("\n"));
  check(missing.length === 0 && other.length === 0, `every file of the new build is there as built (${wanted.size} files; missing: ${missing.slice(0, 8).join(", ") || "none"}; not as built: ${other.slice(0, 8).join(", ") || "none"})`);
  check(more.length === 0, `no file of the older version is left (${more.length}, ${Math.round(more.reduce((n, f) => n + statSync(join(APP, f)).size, 0) / 1024)} kB${more.length ? `: ${more.slice(0, 8).join(", ")}…` : ""})`);
}

let requirement = "";
/** macOS: whether a permission given to the older version still counts for the new one. */
function sameApp() {
  const now = identity("the new", APP);
  const r = Bun.spawnSync(["codesign", "--verify", `-R=${requirement}`, APP]);
  // A Mac's app has no certificate of Apple's yet: each build is another app to what macOS keeps by signature.
  log(`KNOWN ${r.exitCode === 0 ? "the new app meets" : "without a certificate, the new app does not meet"} the released one's requirement (${r.stderr.toString().trim().split("\n").at(-1) || "met"}); its own: ${now}`);
  log(`Gatekeeper on it: ${sh(["spctl", "-a", "-vv", APP]).replaceAll("\n", "; ")}`);
}

/** Windows: a tap of Alt in the window, then Alt+Space, and whether its page goes on. */
async function alt() {
  openByHand();
  await sleep(8000);
  await act("esc");
  await sleep(2000);
  const pid = String(mains()[0]);
  const answers = async (what: string) => {
    const ago = Date.now() - (beats.at(-1)?.at ?? 0);
    return check(ago < 5000 && fresh(RUNS), `Alt: the page answers ${what} (last ${Math.round(ago / 1000)} s ago; a menu open: ${await act("menu", pid)}; in front: ${rows.at(-1)?.front})`);
  };
  await act("click", pid, "500", "400");
  await sleep(2000);
  await answers("before any key");
  await act("alt");
  await sleep(1000);
  await answers("1 s after a tap");
  await act("esc");
  await sleep(5000);
  await answers("5 s after Esc");
  await act("alt");
  // Longer than the minute between two reads of the page's cookies.
  await sleep(100_000);
  await answers("100 s after another tap");
  await shot("after-alt");
  await act("altspace");
  await sleep(2000);
  await shot("alt-space");
  await act("esc");
  await sleep(5000);
  await answers("5 s after the window's own menu (Alt+Space) and Esc");
  await act("click", pid, "500", "400");
  await sleep(5000);
  await answers("after a click in it");
}

async function byPerson() {
  const was = await before();
  await localHour(12);
  offer.on = true;
  openByHand();
  check(!!(await until("the older version's page", 90_000, () => beatOf(OLD, 0))), `${OLD} opens and its page answers`);
  await becomesNew(await pressUpdate(), 5 * MIN, was, { window: "shown", downloads: 1 });
  if (!mac) await alt();
}

async function atNight(login: boolean) {
  const was = await before();
  await localHour(3);
  offer.on = true;
  if (!login) offer.waits = 8000;
  const from = Date.now();
  if (login) openAtLogin();
  else openByHand();
  await until("the app", 60_000, () => mains().length > 0);
  if (!login) check(!!(await until("the older version's page", 90_000, () => beatOf(OLD, from))), `${OLD} opens and its page answers`);
  await becomesNew(from, 5 * MIN, was, { window: login ? "closed" : "shown", downloads: 1 });
}

const cases: Record<string, () => Promise<void>> = {
  person: byPerson,
  earlier: byPerson,
  // Windows: how a notification can be seen on this machine.
  async toasts() {
    const shell = () => ps(`"$((Get-CimInstance Win32_OperatingSystem).Caption) $([Environment]::OSVersion.Version)"; Get-Process ShellExperienceHost, StartMenuExperienceHost, explorer, sihost, ShellHost -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Name) session $($_.SessionId)" }; Get-Service Wpn* | ForEach-Object { "$($_.Name) $($_.Status)" }; Get-AppxPackage *ShellExperienceHost* | ForEach-Object { "$($_.PackageFullName) $($_.Status)" }`);
    log(`the shell: ${(await shell()).replaceAll(/\r?\n/g, "; ")}`);
    log(`its host started: ${await ps("Start-Process 'shell:AppsFolder\\Microsoft.Windows.ShellExperienceHost_cw5n1h2txyewy!App'")}`);
    await sleep(8000);
    log(`the shell: ${(await shell()).replaceAll(/\r?\n/g, "; ")}`);
    openByHand();
    await until("the first opening", 90_000, () => beats.length > 0);
    await sleep(10_000);
    for (const i of [1, 2]) {
      await away("behind");
      const n = notice();
      for (let k = 0; k < 8; k++) {
        await sleep(400);
        await nc("shot", join(seen, `toast-${i}-${k}.png`));
        log(`${Date.now() - n.at} ms: ${await nc("tops")}`);
      }
      log(`${await nc("history", ID)}; ${await nc("mode")}`);
      await sleep(5000);
    }
    process.exit(0);
  },
  // macOS: a person who said no to notifications before the update.
  "said-no": byPerson,
  // In the night's window, started at login and never opened: the released version updates by itself.
  "night-login": () => atNight(true),
  // The same with its window open.
  "night-open": () => atNight(false),
  // The released app as it is. Which roots its page and its updater trust; how far a build signed as its own number
  // gets; and that build's installer run over it by hand.
  async whole() {
    offer.on = true;
    log("── the certificate is not trusted yet ──");
    openByHand();
    await until("the page", 90_000, () => beats.length > 0);
    await sleep(8000);
    if (!mac) log(`the updater, asked: ${await command("update_install")}`);
    check(doors.opened > doors.requests && asked.latest.length === 0 && asked.update.length === 0, `untrusted: neither the page's check nor the updater gets through (${doors.opened} connections, ${doors.requests} requests)`);
    await logout();
    trustIt();
    offer.on = false;
    const was = await before();
    await localHour(12);
    offer.on = true;
    // Above its own number, as the next release will be; the bundle says it was signed as another.
    offer.version = NEW.replace(/\d+$/, (n) => String(Number(n) + 1));
    openByHand();
    await until("the page", 90_000, () => beatOf(OLD, 0));
    check(!!(await until("the page's check", 60_000, () => asked.latest.length > 0)), `trusted by this system: the page's check gets through (${asked.latest.at(-1)?.who})`);
    await pressUpdate();
    check(!!(await until("the updater's request", MIN, () => asked.update.length > 0)), "trusted by this system: the updater's request gets through");
    await until("the download", 2 * MIN, () => downloads.some((d) => d.done));
    await sleep(15_000);
    await shot("refused");
    check(fresh(OLD) && mains().length === 1 && sha(exe) === before0, `${OLD} runs on, untouched, after a bundle announced as another number than it was signed as`);
    if (!mac) {
      const error = await command("update_install");
      check(error.includes(`signed for version ${NEW} but the update endpoint announced version ${offer.version}`), `the signature is good for the released app's key, and the number is why: ${error}`);
      offer.signature = readFileSync(`${oldBundle}.sig`, "utf8").trim();
      if (sha(oldBundle) !== sha(newBundle)) log(`to compare, another bundle's signature: ${await command("update_install")}`);
      offer.signature = "";
    }
    offer.version = NEW;
    await logout();
    log("── the new build's installer over it, by hand ──");
    const from = Date.now();
    if (mac) {
      const dmg = resolve("builds/new", `agentes_${NEW}_universal.dmg`);
      sh(["hdiutil", "attach", "-nobrowse", "-readonly", "-mountpoint", join(os.tmpdir(), "dmg"), dmg]);
      sh(["rm", "-rf", APP]);
      sh(["ditto", join(os.tmpdir(), "dmg/agentes.chat.app"), APP], false);
      sh(["hdiutil", "detach", join(os.tmpdir(), "dmg")]);
      openByHand();
    } else launch(newBundle, "/P", "/UPDATE", "/R", "/ARGS");
    await becomesNew(from, 5 * MIN, was, { window: "shown", downloads: 0 });
  },
};

const run = cases[CASE];
if (!run) throw new Error(`no case ${CASE}`);
// WebView2's debugging port, for the presses. It reads the policy alone when the app runs as administrator, as here.
if (!mac) sh(["reg", "add", "HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments", "/v", "*", "/t", "REG_SZ", "/d", "--remote-debugging-port=9222", "/f"], false);
site.listen(8788, "127.0.0.1");
log(`${CASE} on ${mac ? `macOS ${sh(["sw_vers", "-productVersion"])}` : os.version()} (${process.arch}); the new build is run ${process.env.NEW_RUN}'s`);
let before0 = "";
try {
  await prepare();
  before0 = sha(exe);
  // The released app's own, before anything was changed in it.
  if (mac) {
    mkdirSync("builds/released");
    sh(["tar", "-xzf", oldBundle, "-C", "builds/released"]);
    requirement = identity("the released", "builds/released/agentes.chat.app");
  }
  if (CASE !== "whole") trustIt();
  await sleep(2000);
  await run();
  await again();
} catch (e) {
  check(false, `the test broke: ${e instanceof Error ? e.stack : e}`);
}
await shot("end");
const logs = mac ? join(home, "Library/Logs", ID) : join(process.env.LOCALAPPDATA ?? "", ID, "logs");
for (const dir of [logs, config])
  if (existsSync(dir)) log(`${dir.replace(home, "~")}: ${readdirSync(dir).map((f) => `${f} ${statSync(join(dir, f)).size}`).join(", ")}`);
if (existsSync(join(logs, "window.log"))) log(`window.log:\n${readFileSync(join(logs, "window.log"), "utf8")}`);
if (clockAhead) log(`the clock back: ${await nc("clock", -2)}`);
const failed = results.filter((r) => !r.ok);
const table = [`### ${mac ? "macOS" : "Windows"}: ${CASE}`, "", ...results.map((r) => `- ${r.ok ? "PASS" : "**FAIL**"} ${r.what}`), ""].join("\n");
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, table);
console.log(`\n${table}`);
for (const f of ["mac", "notices"]) rmSync(join(seen, f), { force: true });
process.exit(failed.length ? 1 : 0);
