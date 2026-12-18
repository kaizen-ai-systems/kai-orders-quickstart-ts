import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { text } from "node:stream/consumers";
import test from "node:test";

// Exercise the actual CLI and published SDK. Check the entire HTTP conversation,
// including that the CLI stops when it should. Never load a developer's .env.
async function run(steps, { input = "", exit = 0 } = {}) {
  const mockKey = "test-only";
  const requests = [];
  const keys = [];
  const server = createServer(async (req, res) => {
    const raw = await text(req);
    const step = steps[requests.length];
    requests.push({
      method: req.method, path: req.url, body: raw ? JSON.parse(raw) : undefined,
      auth: req.headers.authorization,
    });
    keys.push(req.headers["idempotency-key"]);
    if (step?.drop) return res.destroy();
    res.writeHead(step ? step.status ?? 200 : 500, { "Content-Type": "application/json" });
    res.end(JSON.stringify(step?.reply ?? { error: "Unexpected request" }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const child = spawn(process.execPath, ["--experimental-strip-types", "src/orders-sample.ts"], {
      timeout: 10_000,
      env: {
        KAIZEN_API_KEY: mockKey,
        KAIZEN_API_BASE_URL: `http://127.0.0.1:${server.address().port}`,
      },
    });
    child.stdin.end(input);
    const [[code], stdout, stderr] = await Promise.all([
      once(child, "close"), text(child.stdout), text(child.stderr),
    ]);
    assert.equal(code, exit, stdout + stderr);
    assert.deepEqual(requests, steps.map(({ path, body }) => ({
      method: "POST", path, body, auth: "Bearer " + mockKey,
    })));
    return { stdout, stderr, keys };
  } finally {
    server.close();
  }
}

const sample = { path: "/v1/akuma/sources/sample", body: {}, reply: { sourceId: "orders-1" } };
const path = "/v1/akuma/queries/interactive";
const ask = {
  path,
  body: {
    sourceId: "orders-1", dialect: "postgres", mode: "sql-and-results",
    prompt: "What is the total for completed orders?",
  },
};
const completed = {
  status: "completed",
  result: { sql: "SELECT SUM(amount) FROM orders WHERE status = 'completed'", rows: [{ total: 325 }] },
  provenance: { provenanceFidelity: "full", dialect: "postgres", tables: ["public.orders"] },
};
const clarify = {
  ...ask,
  reply: {
    status: "needs_clarification",
    clarification: {
      clarificationToken: "choice-1", expiresAt: "2030-01-01T00:00:00Z",
      question: "Which total?",
      options: [{ id: "count", label: "Order count" }, { id: "sum", label: "Sales amount" }],
    },
  },
};
const selection = { path, body: { clarificationToken: "choice-1", optionId: "sum" } };

test("creates the sample, queries its ID and prints completed SQL, rows and provenance", async () => {
  const { stdout } = await run([sample, { ...ask, reply: completed }]);
  assert.ok(stdout.includes(completed.result.sql));
  assert.match(stdout, /325/);
  assert.match(stdout, /Provenance full .*public\.orders/);
});

test("needs_clarification retries a lost reply with the same selection and key", async () => {
  // Drop the connection after reading the first selection, then replay its result.
  const { stdout, keys } = await run([
    sample, clarify, { ...selection, drop: true }, { ...selection, reply: completed },
  ], { input: "2\n" });
  assert.match(stdout, /Which total\?[\s\S]*1 Order count[\s\S]*2 Sales amount/);
  assert.match(keys[2], /^[a-f0-9-]{36}$/);
  assert.equal(keys[3], keys[2]);
  assert.equal(stdout.split(completed.result.sql).length, 2);
});

test("does not retry a refused selection", async () => {
  const conflict = { ...selection, status: 409, reply: { error: "Choice expired" } };
  const { stderr } = await run([sample, clarify, conflict], { input: "2\n", exit: 1 });
  assert.match(stderr, /Choice expired/);
});

test("abstained withholds SQL, rows and warnings", async () => {
  const reply = {
    status: "abstained", code: "no_proof",
    result: { sql: "", warnings: ["Do not show this warning"] },
  };
  const { stdout } = await run([sample, { ...ask, reply }]);
  assert.equal(stdout.trim(), "Kai could not prove an answer. no_proof");
});

test("the SDK rejects an abstention carrying an answer without exposing it", async () => {
  const reply = { status: "abstained", result: completed.result };
  const { stdout, stderr } = await run([sample, { ...ask, reply }], { exit: 1 });
  assert.match(stderr, /abstained/);
  assert.doesNotMatch(stdout + stderr, /SELECT|325/);
});

test("rejected shows only rephrasing advice", async () => {
  const reply = { status: "rejected", result: { error: "Denied", ...completed.result } };
  const { stdout } = await run([sample, { ...ask, reply }]);
  assert.equal(stdout.trim(), "Kai rejected this question. Try rephrasing it.");
});

test("EOF exits with a useful message and never picks an option", async () => {
  const { stderr } = await run([sample, clarify], { exit: 1 });
  assert.match(stderr, /No choice entered/);
});

test("an invalid option never consumes a clarification", async () => {
  const { stderr } = await run([sample, clarify], { input: "3\n", exit: 1 });
  assert.match(stderr, /Choose one of the listed options/);
});

test("503 when the sample is unavailable stops before the query", async () => {
  const { stderr } = await run([{ ...sample, status: 503, reply: { error: "Unavailable" } }], { exit: 1 });
  assert.match(stderr, /Orders Sample is unavailable/);
});
