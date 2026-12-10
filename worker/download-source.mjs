import https from "node:https";
import http from "node:http";
import net from "node:net";
import { lookup } from "node:dns/promises";
import { createWriteStream } from "node:fs";
import { readdir, stat, rm } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import { spawn } from "node:child_process";
import path from "node:path";
import { normalizeVideoUrl, assertSourceSize } from "./video-links.mjs";

export function isPublicAddress(address) {
  if (net.isIP(address) === 4) {
    const [a, b, c] = address.split(".").map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113));
  }
  if (net.isIP(address) === 6) {
    // Permit global unicast only; exclude transition and documentation ranges.
    const parts = address.toLowerCase().split(":");
    const first = parseInt(parts[0], 16), second = parseInt(parts[1] || "0", 16);
    return first >= 0x2000 && first <= 0x3fff && first !== 0x2002 &&
      !(first === 0x2001 && (second < 0x200 || second === 0xdb8)) && first !== 0x3fff;
  }
  return false;
}

export async function resolvePublic(host, resolver = lookup) {
  const addresses = await resolver(host, { all: true, verbatim: true });
  if (!addresses.length || addresses.some((a) => !isPublicAddress(a.address))) {
    throw new Error("This link resolves to a private or unsupported network address.");
  }
  return addresses[0];
}

function fixedLookup(address) {
  return (_host, options, callback) => {
    if (options.all) callback(null, [address]);
    else callback(null, address.address, address.family);
  };
}

async function publicResponse(value, redirects = 0) {
  const { url } = normalizeVideoUrl(value);
  const parsed = new URL(url);
  const address = await resolvePublic(parsed.hostname);
  const response = await new Promise((resolve, reject) => {
    const req = https.get(parsed, { lookup: fixedLookup(address), headers: { "user-agent": "ClipMind/1.0" } }, resolve);
    req.on("error", reject);
    req.setTimeout(60_000, () => req.destroy(new Error("Video download timed out.")));
  });
  if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
    response.resume();
    if (redirects >= 5 || !response.headers.location) throw new Error("Too many redirects in this video link.");
    return publicResponse(new URL(response.headers.location, parsed).toString(), redirects + 1);
  }
  if (response.statusCode !== 200) {
    response.resume();
    throw new Error(`Video link could not be downloaded (${response.statusCode}). Use a public link or upload the file.`);
  }
  return response;
}

export function byteLimit(maxBytes) {
  let bytes = 0;
  return new Transform({ transform(chunk, _encoding, done) {
    bytes += chunk.length;
    if (bytes > maxBytes) done(new Error(`Video exceeds your ${(maxBytes / 1024 ** 3).toFixed(1)} GB file-size limit.`));
    else done(null, chunk);
  } });
}

async function directDownload(url, destination, maxBytes) {
  const res = await publicResponse(url);
  const type = (res.headers["content-type"] || "").split(";")[0];
  if (!type.startsWith("video/") && !["application/octet-stream", "binary/octet-stream"].includes(type)) {
    res.destroy();
    throw new Error("This is a webpage, not a direct video file. Use a YouTube video link, a direct video link, or upload the file.");
  }
  const advertised = Number(res.headers["content-length"]);
  if (advertised > maxBytes) { res.destroy(); assertSourceSize(advertised, maxBytes); }
  await pipeline(res, byteLimit(maxBytes), createWriteStream(destination));
  assertSourceSize((await stat(destination)).size, maxBytes);
}

// yt-dlp must use this local proxy: every destination is DNS-checked and pinned,
// including media hosts and redirects. No user URL can reach the worker's private network.
async function publicProxy() {
  const sockets = new Set();
  const server = http.createServer((_req, res) => { res.writeHead(403); res.end(); });
  server.on("connection", (socket) => { sockets.add(socket); socket.on("close", () => sockets.delete(socket)); });
  server.on("connect", async (req, client, head) => {
    let upstream;
    try {
      const target = new URL(`https://${req.url}`);
      if (target.port && target.port !== "443") throw new Error("HTTPS only");
      const pinned = await resolvePublic(target.hostname);
      upstream = net.connect({ host: pinned.address, port: 443 });
      sockets.add(upstream);
      upstream.on("close", () => sockets.delete(upstream));
      upstream.on("error", () => client.destroy());
      client.on("error", () => upstream.destroy());
      client.on("close", () => upstream.destroy());
      upstream.setTimeout(60_000, () => upstream.destroy());
      upstream.once("connect", () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length) upstream.write(head);
        upstream.pipe(client); client.pipe(upstream);
      });
    } catch { upstream?.destroy(); client.end("HTTP/1.1 403 Forbidden\r\n\r\n"); }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  return { url: `http://127.0.0.1:${address.port}`, close: () => {
    for (const socket of sockets) socket.destroy();
    server.close();
  } };
}

async function youtubeDownload(url, dir, destination, maxBytes) {
  const proxy = await publicProxy();
  try {
    await new Promise((resolve, reject) => {
      const child = spawn("yt-dlp", ["--ignore-config", "--no-playlist", "--no-warnings", "--newline",
        "--proxy", proxy.url, "--socket-timeout", "60", "--retries", "3", "--max-filesize", String(maxBytes),
        "--format", "best[ext=mp4]/best", "--output", destination, "--", url], { stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, NO_PROXY: "", no_proxy: "" } });
      let failure = "", over = false, checking = false;
      child.stdout.on("data", () => {});
      child.stderr.on("data", (data) => { failure = (failure + data).slice(-2000); });
      // --max-filesize is only a metadata check; bound actual bytes even for unknown sizes.
      const timer = setInterval(async () => {
        if (checking) return;
        checking = true;
        try {
          const names = await readdir(dir);
          const sizes = await Promise.all(names.filter((n) => n.startsWith("source")).map((n) => stat(path.join(dir, n)).then((s) => s.size).catch(() => 0)));
          if (sizes.reduce((sum, size) => sum + size, 0) > maxBytes) { over = true; child.kill("SIGKILL"); }
        } finally { checking = false; }
      }, 250);
      child.on("error", () => { clearInterval(timer); reject(new Error("YouTube downloads require the updated processing server. Redeploy the worker.")); });
      child.on("close", (code) => {
        clearInterval(timer);
        if (over || /larger than max-filesize/i.test(failure)) reject(new Error(`Video exceeds your ${(maxBytes / 1024 ** 3).toFixed(1)} GB file-size limit.`));
        else if (code !== 0) reject(new Error("YouTube could not provide this video. It may be private, restricted, or blocking server downloads. Upload the file instead."));
        else resolve();
      });
    });
    const size = await stat(destination).then((s) => s.size).catch(() => 0);
    assertSourceSize(size, maxBytes);
  } finally { proxy.close(); }
}

export async function downloadSource(value, dir, maxBytes) {
  const source = normalizeVideoUrl(value);
  const destination = path.join(dir, "source.mp4");
  // Only a fully finished source is reused; partial files are never analyzed.
  const marker = path.join(dir, "source-ready.json");
  const { readFile, writeFile } = await import("node:fs/promises");
  const saved = await readFile(marker, "utf8").then(JSON.parse).catch(() => null);
  const have = await stat(destination).then((s) => s.size).catch(() => 0);
  if (saved?.url === source.url && saved.size === have && have > 0) { assertSourceSize(have, maxBytes); return { path: destination, size: have }; }
  for (const name of await readdir(dir)) if (name.startsWith("source")) await rm(path.join(dir, name), { force: true });
  try {
    if (source.kind === "youtube") await youtubeDownload(source.url, dir, destination, maxBytes);
    else await directDownload(source.url, destination, maxBytes);
    const size = (await stat(destination)).size;
    await writeFile(marker, JSON.stringify({ url: source.url, size }));
    return { path: destination, size };
  } catch (error) {
    for (const name of await readdir(dir)) if (name.startsWith("source")) await rm(path.join(dir, name), { force: true });
    error.retryable = false;
    throw error;
  }
}