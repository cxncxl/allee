#!/usr/bin/env node
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { EngineDefinition, EngineRegistrationError } from "../dist/index.js";
import { parseArguments } from "./arguments.mjs";
import { CliError, emit, encode, runWithOutput } from "./output.mjs";

async function main() {
  const { command, enginePath, steps, output, recipeArgs } = parseArguments(
    process.argv.slice(2),
  );

  let engine;
  try {
    ({ default: engine } = await import(
      pathToFileURL(resolve(enginePath)).href
    ));
  } catch (error) {
    if (error instanceof EngineRegistrationError) {
      throw new CliError(error.message);
    }
    throw new CliError("Could not load engine module");
  }

  if (!(engine instanceof EngineDefinition)) {
    throw new CliError("Engine module must default-export an Allee engine");
  }

  if (command === "list") {
    emit(engine.list());
    return;
  }

  const prepared = engine.prepareRun(steps, recipeArgs);
  const { diagnostics } = prepared;

  if (command === "validate" || diagnostics.length > 0) {
    emit({ valid: diagnostics.length === 0, diagnostics });
    if (diagnostics.length > 0) process.exitCode = 1;
    return;
  }

  const report = await runWithOutput(prepared, output);
  emit(report);
  if (report.status === "failed") process.exitCode = 1;
}

main().catch((error) => {
  process.stderr.write(
    encode({
      error: error instanceof CliError ? error.message : "Allee failed",
    }),
  );
  process.exitCode = 1;
});
