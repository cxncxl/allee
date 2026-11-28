#!/usr/bin/env node
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { EngineDefinition, EngineRegistrationError } from "../dist/index.js";
import { searchIndex } from "./index/search.mjs";
import { manageIndex } from "./index/registry.mjs";
import { manageModel } from "./index/models.mjs";
import { parseArguments } from "./arguments.mjs";
import { CliError, emit, encode, runWithOutput } from "./output.mjs";

async function main() {
  const options = parseArguments(process.argv.slice(2));
  if (options.command === "index-model") {
    emit(await manageModel(options));
    return;
  }

  const { command, enginePath, steps, output, recipeArgs, recipeQuery } =
    options;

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

  if (command === "index") {
    const result = await manageIndex(options.indexAction, engine, enginePath);
    emit(result);
    if (result.status === "stale") process.exitCode = 1;
    return;
  }

  if (command === "search") {
    emit(await searchIndex(engine, options));
    return;
  }

  if (command === "list") {
    emit(engine.list());
    return;
  }

  if (command === "recipe") {
    const matches = engine.findRecipes(recipeQuery);
    if (matches.length === 0) {
      throw new CliError(`No recipe found for ${JSON.stringify(recipeQuery)}`);
    }
    if (matches.length > 1) {
      throw new CliError(
        `Recipe name ${JSON.stringify(recipeQuery)} is ambiguous. Use one of these IDs: ${matches.map(({ id }) => JSON.stringify(id)).join(", ")}`,
      );
    }

    emit(matches[0]);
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
