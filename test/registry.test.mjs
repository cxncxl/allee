import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseArguments } from "../bin/arguments.mjs";
import { createOllama } from "../bin/index/ollama.mjs";
import { openIndex } from "../bin/index/database.mjs";
import { searchIndex } from "../bin/index/search.mjs";
import { manageIndex } from "../bin/index/registry.mjs";

test("refreshes and verifies the registry against the model and index files", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "allee-index-test-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));

  const model = "qwen3-embedding:0.6b";
  const enginePath = "engines/fixture.ts";
  const path = join(cwd, ".allee/fixture-index.sqlite");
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
    indexPath: "../.allee/fixture-index.sqlite",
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

  const original = await readFile(path);
  const database = await openIndex(path, { readOnly: true });
  try {
    const rows = database
      .prepare("SELECT id, name, kind, vector FROM entries ORDER BY rowid")
      .all();
    assert.deepEqual(
      rows.map(({ id, name, kind, vector }) => ({
        id,
        name,
        kind,
        vector: [
          Buffer.from(vector).readFloatLE(0),
          Buffer.from(vector).readFloatLE(4),
        ],
      })),
      [
        { id: "check-id", name: "Check", kind: "recipe", vector: [1, 0] },
        { id: "Response", name: "Response", kind: "state", vector: [0, 1] },
      ],
    );
  } finally {
    database.close();
  }
  assert.deepEqual(await run("verify"), { status: "current", path, model });
  assert.equal(embeds, 1);

  malformed = true;
  await assert.rejects(run("refresh"), /invalid embedding vectors/);
  assert.deepEqual(await readFile(path), original);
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

test("search ranks exact cosine matches and filters without querying a stale index", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "allee-search-test-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const model = "qwen3-embedding:0.6b";
  await mkdir(join(cwd, ".allee"));
  await writeFile(join(cwd, ".allee/model.json"), JSON.stringify({ model }));

  const engine = {
    indexPath: "index.sqlite",
    list: () => ({
      recipes: [
        { id: "opposite", name: "Shared", description: "" },
        { id: "same", name: "Shared", description: "" },
      ],
      states: [{ name: "State", description: "" }],
    }),
  };
  let queries = 0;
  let queryVector = [3, 0];
  let digest = "digest";
  const ollama = {
    models: async () => [{ model, digest }],
    async embed(selected, input) {
      assert.equal(selected, model);
      if (input.length === 3)
        return [
          [-10, 0],
          [2, 0],
          [0, 5],
        ];
      assert.deepEqual(input, ["find a match"]);
      queries++;
      return [queryVector];
    },
  };
  const options = { cwd, ollama };
  const run = (...filters) =>
    searchIndex(
      engine,
      parseArguments([
        "search",
        "-engine",
        "engine.ts",
        "-query",
        "find a match",
        ...filters,
      ]),
      options,
    );

  await manageIndex("refresh", engine, "engine.ts", options);
  const { results } = await run();
  assert.deepEqual(results, [
    { id: "same", name: "Shared", kind: "recipe", score: 1 },
    { id: "State", name: "State", kind: "state", score: 0 },
    { id: "opposite", name: "Shared", kind: "recipe", score: -1 },
  ]);
  assert.equal(queries, 1);
  assert.deepEqual((await run("-only-states")).results, [results[1]]);
  assert.deepEqual((await run("-only-recipes")).results, [
    results[0],
    results[2],
  ]);
  assert.throws(() => run("-only-states", "-only-recipes"), /Use only one/);
  assert.throws(
    () => parseArguments(["search", "-query", "find a match"]),
    /Missing option -engine/,
  );
  assert.throws(
    () => parseArguments(["search", "-engine", "engine.ts", "-query", " "]),
    /must not be empty/,
  );

  assert.deepEqual((await run("-only-recipes", "-k", "1")).results, [
    results[0],
  ]);
  assert.deepEqual((await run("-k", "10")).results, results);
  for (const invalid of ["0", "-1", "1.5", "abc", "9007199254740992"]) {
    assert.throws(() => run("-k", invalid), /positive integer/);
  }

  queryVector = [1];
  await assert.rejects(run(), /invalid query vector/);
  digest = "changed";
  await assert.rejects(run(), /stale.*model-changed/);
  assert.equal(queries, 6);
});
