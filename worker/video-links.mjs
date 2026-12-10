// Browser-safe validation shared by the app and the independently deployed worker.
const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"]);

export function normalizeVideoUrl(value) {
  let url;
  try { url = new URL(value.trim()); } catch { throw new Error("Enter a complete video link starting with https://."); }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) {
    throw new Error("Use a public HTTPS video link without login details or a custom port.");
  }
  const host = url.hostname.toLowerCase();
  if (!host.includes(".") || host.endsWith(".") || /^[\d.]+$/.test(host) || host.includes(":") ||
      /(?:^|\.)(localhost|local|internal|lan|test|invalid|example)$/.test(host)) {
    throw new Error("Use a publicly accessible video link.");
  }
  if (YOUTUBE_HOSTS.has(host)) {
    const id = host === "youtu.be" ? url.pathname.split("/")[1] :
      url.pathname === "/watch" ? url.searchParams.get("v") :
      /^\/(shorts|embed|live)\//.test(url.pathname) ? url.pathname.split("/")[2] : null;
    if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) throw new Error("Paste a link to one YouTube video, not a playlist or channel.");
    return { url: `https://www.youtube.com/watch?v=${id}`, kind: "youtube", fileName: `YouTube-${id}.mp4` };
  }
  url.hash = "";
  let name;
  try { name = decodeURIComponent(url.pathname.split("/").at(-1) || "Linked video.mp4"); }
  catch { name = "Linked video.mp4"; }
  name = name.replace(/[\x00-\x1f\\/]/g, "_").slice(0, 250);
  return { url: url.toString(), kind: "direct", fileName: /\.(mp4|mov|mkv|webm|avi|m4v|mpg|mpeg|wmv|flv|ts|mts|3gp)$/i.test(name) ? name : "Linked video.mp4" };
}

export function assertSourceSize(size, maxBytes) {
  if (!Number.isSafeInteger(size) || size <= 0) throw new Error("The video link returned an empty or invalid file.");
  if (size > maxBytes) throw new Error(`Video exceeds your ${(maxBytes / 1024 ** 3).toFixed(1)} GB file-size limit.`);
}