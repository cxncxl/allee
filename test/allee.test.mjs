import { z } from "zod";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import Allee from "../dist/index.js";

test("installed CLI validates and runs a TypeScript fixture", async (t) => {
  const server = createServer();
  let transport = "http";
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    await new Promise((resolve) => server.close(resolve));
  } catch (error) {
    if (!["EPERM", "EACCES"].includes(error.code)) throw error;
    transport = "file";
    t.diagnostic("Loopback is restricted; running the file-backed fixture");
  }
  const cwd = mkdtempSync(join(tmpdir(), "allee-test-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(join(cwd, "package.json"), JSON.stringify({ type: "module" }));
  const archives = JSON.parse(
    execFileSync("npm", [
      "pack",
      ".",
      "./node_modules/zod",
      "--ignore-scripts",
      "--json",
      "--cache",
      join(cwd, "cache"),
      "--pack-destination",
      cwd,
    ]),
  );
  execFileSync(
    "npm",
    [
      "install",
      "--offline",
      "--cache",
      join(cwd, "cache"),
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      ...archives.map(({ filename }) => join(cwd, filename)),
    ],
    { cwd },
  );
  cpSync(new URL("../fixtures", import.meta.url), join(cwd, "fixtures"), {
    recursive: true,
  });

  function cli(command, steps, output, recipeArgs, rawArgs) {
    const args = [command, "-engine", "fixtures/engine.ts"];
    if (steps) args.push("-steps", JSON.stringify(steps));
    if (output) args.push("-output", output);
    if (recipeArgs !== undefined)
      args.push("-args", JSON.stringify(recipeArgs));
    if (rawArgs !== undefined) args.push("-args", rawArgs);
    const result = spawnSync(join(cwd, "node_modules/.bin/allee"), args, {
      cwd,
      encoding: "utf8",
      timeout: 10000,
      env: { ...process.env, ALLEE_FIXTURE_TRANSPORT: transport },
    });
    assert.ifError(result.error);
    const malformed = recipeArgs === null || rawArgs !== undefined;
    assert.equal(malformed ? result.stdout : result.stderr, "");
    return {
      status: result.status,
      body: JSON.parse(malformed ? result.stderr : result.stdout),
    };
  }

  function getRecipe(query, engine = "fixtures/engine.ts") {
    const result = spawnSync(
      join(cwd, "node_modules/.bin/allee"),
      ["recipe", "get", query, "-engine", engine],
      { cwd, encoding: "utf8", timeout: 10000 },
    );

    assert.ifError(result.error);
    assert.equal(result.status === 0 ? result.stderr : result.stdout, "");
    return {
      status: result.status,
      body: JSON.parse(result.stdout || result.stderr),
    };
  }

  const metadata = cli("list").body.recipes.find(
    ({ id }) => id === "check-input",
  );
  assert.deepEqual(getRecipe("check-input"), { status: 0, body: metadata });
  assert.deepEqual(getRecipe("Check input"), { status: 0, body: metadata });
  assert.equal(getRecipe("missing").status, 1);

  writeFileSync(
    join(cwd, "duplicate.mjs"),
    `
    import Allee from "allee";
    const recipes = ["first", "second"].map(id => Allee.Recipe({
      id, name: "Duplicate", description: "", dependsOn: [], async execute() {},
    }));
    export default Allee.Engine({ states: [], recipes });
  `,
  );
  const ambiguous = getRecipe("Duplicate", "duplicate.mjs");
  assert.equal(ambiguous.status, 1);
  assert.match(ambiguous.body.error, /"first", "second"/);
  assert.equal(getRecipe("second", "duplicate.mjs").body.id, "second");

  assert.equal(cli("list").body.recipes[1].produces, "HTTP response");
  assert.deepEqual(cli("validate", ["start", "check"]).body, {
    valid: true,
    diagnostics: [],
  });
  assert.deepEqual(cli("run", ["check", "unknown", "start"], "invalid"), {
    status: 1,
    body: {
      valid: false,
      diagnostics: [
        {
          index: 0,
          recipeId: "check",
          kind: "missing-state",
          state: "Running fixture",
          producers: ["start"],
        },
        { index: 1, recipeId: "unknown", kind: "unknown-recipe" },
      ],
    },
  });
  assert.equal(existsSync(join(cwd, "invalid")), false);

  const steps = [
    "start",
    "check",
    { recipeId: "check-input", id: "first" },
    { recipeId: "check-input", id: "second" },
    "fail",
  ];
  const recipeArgs = {
    first: { expected: " ready " },
    second: { expected: "different" },
  };

  assert.equal(
    cli("list").body.recipes.find(({ id }) => id === "check-input").argsSchema
      .properties.expected.type,
    "string",
  );

  for (const payload of [{}, { ...recipeArgs, first: { expected: 42 } }]) {
    const invalid = cli("run", steps, "bad-input", payload);
    assert.equal(invalid.status, 1);
    assert.ok(
      invalid.body.diagnostics.some(
        (diagnostic) =>
          diagnostic.kind === "invalid-arguments" && diagnostic.id === "first",
      ),
    );
    assert.equal(existsSync(join(cwd, "bad-input")), false);
  }

  assert.equal(
    cli("run", steps, "malformed", null).body.error,
    "-args must be a JSON object",
  );
  assert.equal(cli("run", steps, "malformed", undefined, "{").status, 1);
  assert.equal(existsSync(join(cwd, "malformed")), false);

  for (const repeated of [
    [...steps, { recipeId: "check-input", id: "second" }],
    [...steps, { recipeId: "check-input", id: "check" }],
  ]) {
    assert.ok(
      cli("validate", repeated, undefined, recipeArgs).body.diagnostics.some(
        (diagnostic) => diagnostic.kind === "duplicate-step-id",
      ),
    );
  }

  const aliased = cli("run", steps, "aliased", recipeArgs);
  assert.equal(aliased.status, 1);
  assert.deepEqual(aliased.body.steps.slice(2), [
    { index: 2, recipeId: "check-input", id: "first", status: "passed" },
    {
      index: 3,
      recipeId: "check-input",
      id: "second",
      status: "failed",
      failureKind: "assertion",
      error: "Fixture response differed from the expectation",
    },
    { index: 4, recipeId: "fail", status: "skipped" },
  ]);

  const runtime = cli("run", ["runtime-error"], "runtime");
  assert.deepEqual(runtime.body.steps[0], {
    index: 0,
    recipeId: "runtime-error",
    status: "failed",
    error: "Recipe execution failed",
    failureKind: "runtime",
    phase: "execute",
    details: { operation: "fixture setup" },
  });
  assert.doesNotMatch(
    readFileSync(join(cwd, "runtime", "report.json"), "utf8"),
    /internal fixture error/,
  );

  for (const [output, steps, statuses] of [
    ["pass", ["start", "check", "check"], ["passed", "passed", "passed"]],
    [
      "fail",
      ["start", "check", "fail", "check"],
      ["passed", "passed", "failed", "skipped"],
    ],
  ]) {
    const result = cli("run", steps, output);
    assert.equal(
      result.status,
      output === "pass" ? 0 : 1,
      JSON.stringify(result.body),
    );
    assert.deepEqual(
      result.body.steps.map((step) => step.status),
      statuses,
    );
    if (output === "fail") {
      assert.equal(result.body.steps[2].error, "Fixture assertion failed");
      assert.equal(result.body.steps[2].failureKind, "assertion");
    }
    const read = (file) => readFileSync(join(cwd, output, file), "utf8");
    assert.equal(read("closed.txt"), "closed");
    assert.equal(read("response.txt"), "ready");
    assert.deepEqual(JSON.parse(read("report.json")), result.body);
    assert.deepEqual(JSON.parse(read("state.json")), {
      "HTTP response": "ready",
    });
    assert.doesNotMatch(
      read("report.json") + read("state.json"),
      /fixture-secret|Running fixture/,
    );
  }
});

test("invalid results leave the previous payload intact and clean up in reverse order", async () => {
  const value = Allee.State({
    name: "Value",
    description: "A verified string",
    serialize: (value) => value,
    payloadSchema: z.string().trim(),
  });
  const other = Allee.State({
    name: "Other",
    description: "",
    payloadSchema: z.unknown(),
  });
  for (const [result, error] of [
    [value.with(10), "Recipe returned an invalid state payload"],
    [other.with("wrong"), "Recipe returned an unexpected state"],
  ]) {
    const cleanup = [];
    const engine = Allee.Engine({
      states: [value, other],
      recipes: [
        Allee.Recipe({
          id: "start",
          name: "Start",
          description: "",
          dependsOn: [],
          produces: value,
          async execute(context) {
            context.defer(() => cleanup.push("first"));
            context.defer(() => {
              cleanup.push("second");
              throw new Error("private error");
            });
            return value.with(" original ");
          },
        }),
        Allee.Recipe({
          id: "invalid",
          name: "Invalid",
          description: "",
          dependsOn: [value],
          produces: value,
          async execute() {
            return result;
          },
        }),
      ],
    });
    const run = await engine.run(["start", "invalid"], "/unused");
    assert.equal(run.report.steps[1].error, error);
    assert.equal(run.state.Value, "original");
    assert.deepEqual(cleanup, ["second", "first"]);
    assert.deepEqual(run.report.cleanupErrors, [1]);
  }
});

test("preflight applies defaults and parses bare repeats once per occurrence", async () => {
  let parses = 0;
  const inputs = [];
  const recipe = Allee.Recipe({
    id: "read",
    name: "Read",
    description: "",
    dependsOn: [],
    args: z
      .object({ value: z.string().default("fallback") })
      .prefault({})
      .transform(({ value }) => {
        parses++;
        return value.toUpperCase();
      }),
    async execute(context) {
      inputs.push(context.args);
    },
  });
  const engine = Allee.Engine({ states: [], recipes: [recipe] });

  const prepared = engine.prepareRun(["read", "read"]);
  assert.deepEqual(prepared.diagnostics, []);
  assert.equal(parses, 2);
  assert.deepEqual(inputs, []);

  await prepared.run("/unused");
  assert.equal(parses, 2);
  assert.deepEqual(inputs, ["FALLBACK", "FALLBACK"]);

  await engine.run(["read", "read"], "/unused", { read: { value: "shared" } });
  assert.equal(parses, 4);
  assert.deepEqual(inputs.slice(2), ["SHARED", "SHARED"]);

  assert.deepEqual(engine.validate([], { unused: {} }), [
    { kind: "unknown-argument-key", key: "unused" },
  ]);
});
