import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import test from "node:test";

test("Разбор входящих заявок через HTTP", { timeout: 10_000 }, async (t) => {
  const server = spawn(process.execPath, ["server.mjs"], {
    cwd: new URL(".", import.meta.url),
    env: { ...process.env, PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const closed = once(server, "close");

  t.after(async () => {
    server.kill();
    await closed;
  });

  const lines = createInterface({ input: server.stdout });
  const { value: url } = await lines[Symbol.asyncIterator]().next();

  async function post(body) {
    const response = await fetch(new URL("/api/triage", url), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    return [response.status, await response.json()];
  }

  await t.test("Возвращает тему и черновик", async () => {
    const [code, result] = await post(JSON.stringify({ text: "Сколько стоит доставка?" }));

    assert.equal(code, 200);
    assert.equal(result.status, "ready");
    assert.equal(result.topic, "delivery");
    assert.ok(result.draft.trim());
  });

  await t.test("Отклоняет некорректный ввод", async () => {
    for (const body of ["{", "null", "{}", '{"text":12}', '{"text":""}', '{"text":"  "}']) {
      assert.deepEqual(await post(body), [400, { status: "invalid_input" }], body);
    }
  });

  for (const marker of ["timeout", "error", "bad-json", "bad-topic", "empty-draft"]) {
    await t.test(`Ручной разбор при [${marker}]`, async () => {
      const actual = await post(JSON.stringify({ text: `[${marker}]` }));
      assert.deepEqual(actual, [
        200,
        { status: "manual_review", topic: null, draft: null },
      ]);
    });
  }
});
