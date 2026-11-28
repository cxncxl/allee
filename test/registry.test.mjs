import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseArguments } from "../bin/arguments.mjs";
import { createOllama } from "../bin/index/ollama.mjs";
import { manageIndex } from "../bin/index/registry.mjs";

test("refreshes and verifies the registry against the model and index files", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "allee-index-test-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));

  const model = "qwen3-embedding:0.6b";
  const enginePath = "engines/fixture.ts";
  const path = join(cwd, ".allee/fixture-index.json");
  let digest = "one";
  let malformed = false;
  let embeds = 0;
  const ollama = createOllama(async (url, { body }) => {
    if (url.endsWith("/api/tags"))
      return Response.json({ models: [{ model, digest }] });

    assert.ok(url.endsWith("/api/embed"));
    assert.deepEqual(JSON.parse(body), {
      model,
      input: [
        "Check\ncheck-id\nVerify output",
        "Response\nResponse\nA verified response",
      ],
      truncate: false,
    });
    embeds++;
    return Response.json({
      embeddings: malformed
        ? [[1], [0, 1]]
        : [
            [1, 0],
            [0, 1],
          ],
    });
  });
  const registry = {
    states: [{ name: "Response", description: "A verified response" }],
    recipes: [
      {
        id: "check-id",
        name: "Check",
        description: "Verify output",
        inputs: {},
        produces: "Response",
      },
    ],
  };
  const engine = {
    indexPath: "../.allee/fixture-index.json",
    list: () => registry,
  };
  const run = (action) => {
    const options = parseArguments(["index", action, "-engine", enginePath]);
    return manageIndex(options.indexAction, engine, options.enginePath, {
      cwd,
      ollama,
    });
  };

  assert.throws(
    () => parseArguments(["index", "refresh"]),
    /Missing option -engine/,
  );
  assert.equal((await run("verify")).reason, "missing-index");
  await assert.rejects(run("refresh"), /Select an embedding model/);

  await mkdir(join(cwd, ".allee"));
  const select = (name) =>
    writeFile(join(cwd, ".allee/model.json"), JSON.stringify({ model: name }));
  await select(model);
  assert.deepEqual(await run("refresh"), {
    status: "refreshed",
    path,
    model,
    count: 2,
  });

  const original = await readFile(path, "utf8");
  assert.deepEqual(JSON.parse(original), [
    { name: "Check", kind: "recipe", vector: [1, 0] },
    { name: "Response", kind: "state", vector: [0, 1] },
  ]);
  const lock = JSON.parse(await readFile(path + ".lock", "utf8"));
  assert.deepEqual(lock.ids, ["check-id", "Response"]);
  assert.deepEqual(await run("verify"), { status: "current", path, model });
  assert.equal(embeds, 1);

  malformed = true;
  await assert.rejects(run("refresh"), /invalid embedding vectors/);
  assert.equal(await readFile(path, "utf8"), original);
  assert.equal((await run("verify")).status, "current");

  await select("nomic-embed-text:latest");
  assert.equal((await run("verify")).reason, "model-changed");
  await select(model);
  digest = "two";
  assert.equal((await run("verify")).reason, "model-changed");
  registry.recipes[0].description = "A different description";
  assert.equal((await run("verify")).reason, "registry-changed");
  await writeFile(path, "[]");
  assert.equal((await run("verify")).reason, "invalid-index");
});
