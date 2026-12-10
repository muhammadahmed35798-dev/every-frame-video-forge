import test from "node:test";
import assert from "node:assert/strict";
import { isPublicAddress, resolvePublic, byteLimit } from "./download-source.mjs";
import { Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";

test("private and special-use destinations are blocked", () => {
  for (const address of ["127.0.0.1", "10.1.1.1", "169.254.169.254", "172.16.1.1", "192.168.1.1", "100.64.1.1", "198.18.0.1", "::1", "::ffff:127.0.0.1", "fc00::1", "fe80::1", "2001:db8::1", "2002:7f00:1::"]) assert.equal(isPublicAddress(address), false, address);
  assert.equal(isPublicAddress("8.8.8.8"), true);
  assert.equal(isPublicAddress("2606:4700:4700::1111"), true);
});
test("mixed public/private DNS answers are rejected before connecting", async () => {
  await assert.rejects(resolvePublic("video.host", async () => [{ address: "8.8.8.8", family: 4 }, { address: "127.0.0.1", family: 4 }]));
  assert.deepEqual(await resolvePublic("video.host", async () => [{ address: "8.8.8.8", family: 4 }]), { address: "8.8.8.8", family: 4 });
});
test("streaming downloads stop when actual bytes exceed the limit", async () => {
  const sink = () => new Writable({ write(_chunk, _encoding, next) { next(); } });
  await assert.rejects(pipeline(Readable.from([Buffer.alloc(6), Buffer.alloc(5)]), byteLimit(10), sink()));
  await pipeline(Readable.from([Buffer.alloc(6), Buffer.alloc(4)]), byteLimit(10), sink());
});