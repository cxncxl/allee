import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseArguments } from "../bin/arguments.mjs";
import { manageModel } from "../bin/index/models.mjs";
import { createOllama } from "../bin/index/ollama.mjs";

test("manages local models and persists a project selection", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "allee-model-test-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));

  const installed = new Set();
  const ollama = createOllama(async (url, { method, body }) => {
    const path = new URL(url).pathname;
    assert.equal(new URL(url).origin, "http://127.0.0.1:11434");
    switch (path) {
      case "/api/tags":
        assert.equal(method, "GET");
        return Response.json({
          models: [...installed].map((model) => ({ model })),
        });
      case "/api/pull": {
        assert.equal(method, "POST");
        const request = JSON.parse(body);
        assert.equal(request.stream, false);
        installed.add(request.model);
        return Response.json({ status: "success" });
      }
      case "/api/delete":
        assert.equal(method, "DELETE");
        installed.delete(JSON.parse(body).model);
        return new Response();
      default:
        assert.fail(`Unexpected request ${path}`);
    }
  });
  const run = (...args) =>
    manageModel(parseArguments(["index", "model", ...args]), { cwd, ollama });

  assert.equal((await run("list")).selected, null);
  await assert.rejects(run("use", "nomic-embed-text"), /not installed/);
  assert.deepEqual(await run("install", "nomic-embed-text"), {
    model: "nomic-embed-text:latest",
    status: "installed",
  });
  await run("use", "nomic-embed-text");
  assert.deepEqual(
    JSON.parse(await readFile(join(cwd, ".allee/model.json"), "utf8")),
    { model: "nomic-embed-text:latest" },
  );

  let result = await run("list");
  assert.equal(result.selected, "nomic-embed-text:latest");
  assert.equal(
    result.models.find(({ name }) => name === result.selected).installed,
    true,
  );

  await run("uninstall", "nomic-embed-text");
  result = await run("list");
  assert.equal(
    result.models.find(({ name }) => name === result.selected).installed,
    false,
  );
  assert.throws(
    () => parseArguments(["index", "model", "install", "unknown"]),
    /Unsupported model/,
  );
});

test("reports a missing Ollama service and rejects unsuccessful pull responses", async () => {
  const offline = createOllama(async () => {
    throw new TypeError("offline");
  });
  await assert.rejects(offline.models(), /Start Ollama/);

  const failed = createOllama(async () =>
    Response.json({ error: "pull failed" }),
  );
  await assert.rejects(
    failed.install("nomic-embed-text:latest"),
    /did not confirm/,
  );
});
