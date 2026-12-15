// Runs on node:test with --conditions=react-server, so `server-only` resolves to its empty module.
import assert from "node:assert/strict";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, it } from "node:test";
import { confirmSignature } from "../src/lib/fix/confirm.ts";

const SIG = "1".repeat(64);
const servers: Server[] = [];

/** A local RPC on a real socket, so the time limit is tested on the real fetch. */
async function rpc(handler: RequestListener): Promise<string> {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
const answers = (value: unknown) =>
  rpc((_, res) => res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { value: [value] } })));
const stalls = () => rpc(() => {});
const throttles = () => rpc((_, res) => void res.writeHead(429).end("Too many requests"));

afterEach(() => {
  for (const s of servers.splice(0)) {
    s.closeAllConnections();
    s.close();
  }
});

describe("confirmSignature", { timeout: 10_000 }, () => {
  it("reads pending, confirmed and failed", async () => {
    const ask = async (v: unknown) => confirmSignature(SIG, { urls: [await answers(v)] });
    assert.deepEqual(await ask(null), { status: "pending" });
    assert.deepEqual(await ask({ err: null, confirmationStatus: "processed", slot: 7 }), {
      status: "pending",
      slot: 7,
    });
    assert.deepEqual(await ask({ err: null, confirmationStatus: "finalized", slot: 7 }), {
      status: "confirmed",
      slot: 7,
    });
    assert.deepEqual(await ask({ err: "AccountInUse", slot: 7 }), {
      status: "failed",
      err: '"AccountInUse"',
      slot: 7,
    });
  });

  it("gives up on an RPC that never answers", async () => {
    const urls = [await stalls()];
    const started = Date.now();
    await assert.rejects(confirmSignature(SIG, { urls, timeoutMs: 100 }), /no answer in 0\.1 s/);
    assert.ok(Date.now() - started < 2_000);
  });

  it("gives up on an RPC that sends headers and then stalls", async () => {
    const urls = [await rpc((_, res) => void res.writeHead(200).write("{"))];
    await assert.rejects(confirmSignature(SIG, { urls, timeoutMs: 100 }), /no answer in 0\.1 s/);
  });

  it("asks the next RPC when the first stalls or throttles", async () => {
    const good = await answers({ err: null, confirmationStatus: "confirmed", slot: 9 });
    for (const bad of [await stalls(), await throttles()])
      assert.deepEqual(await confirmSignature(SIG, { urls: [bad, good], timeoutMs: 200 }), {
        status: "confirmed",
        slot: 9,
      });
  });

  it("names every reason when no RPC answers", async () => {
    const urls = [await stalls(), await throttles()];
    await assert.rejects(
      confirmSignature(SIG, { urls, timeoutMs: 100 }),
      /no answer in 0\.1 s; HTTP 429/,
    );
  });
});
