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

  function cli(command, steps, output) {
    const args = [command, "-engine", "fixtures/engine.ts"];
    if (steps) args.push("-steps", JSON.stringify(steps));
    if (output) args.push("-output", output);
    const result = spawnSync(join(cwd, "node_modules/.bin/allee"), args, {
      cwd,
      encoding: "utf8",
      timeout: 10000,
      env: { ...process.env, ALLEE_FIXTURE_TRANSPORT: transport },
    });
    assert.ifError(result.error);
    assert.equal(result.stderr, "");
    return { status: result.status, body: JSON.parse(result.stdout) };
  }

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
    if (output === "fail")
      assert.equal(result.body.steps[2].error, "Fixture assertion failed");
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
