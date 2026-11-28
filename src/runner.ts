import { AssertionFailure } from "./assertion.js";
import { RunContext, contextData } from "./context.js";
import type { Json } from "./state.js";
import type { RecipeDefinition } from "./recipe.js";

type StepResult = {
  index: number;
  recipeId: string;
} & ({ status: "passed" | "skipped" } | { status: "failed"; error: string });

export async function runSequence(
  sequence: readonly string[],
  recipes: ReadonlyMap<string, RecipeDefinition>,
  outputDirectory: string,
) {
  const context = new RunContext(outputDirectory);
  const { values, cleanups } = contextData.get(context)!;
  const results: StepResult[] = [];
  let failed = false;

  for (const [index, recipeId] of sequence.entries()) {
    if (failed) {
      results.push({ index, recipeId, status: "skipped" });
      continue;
    }

    const recipe = recipes.get(recipeId)!;
    let error = "Recipe execution failed";

    try {
      const result = await recipe.execute(context);
      error = "Recipe returned an unexpected state";

      if (recipe.produces) {
        if (result?.state !== recipe.produces) throw new Error(error);
        error = "Recipe returned an invalid state payload";
        values.set(recipe.produces, recipe.produces.parse(result.payload));
      } else if (result !== undefined) {
        throw new Error(error);
      }

      results.push({ index, recipeId, status: "passed" });
    } catch (cause) {
      if (
        error === "Recipe execution failed" &&
        cause instanceof AssertionFailure
      ) {
        error = cause.message;
      }

      results.push({ index, recipeId, status: "failed", error });
      failed = true;
    }
  }

  const state: Record<string, Json> = Object.create(null);
  const serializationErrors: string[] = [];

  for (const [definition, payload] of values) {
    if (!definition.exportEnabled) continue;

    try {
      const encoded = JSON.stringify(definition.exportValue(payload));
      if (encoded === undefined) throw new Error("Missing JSON value");
      state[definition.name] = JSON.parse(encoded);
    } catch {
      serializationErrors.push(definition.name);
    }
  }

  const cleanupErrors: number[] = [];

  while (cleanups.length > 0) {
    const index = cleanups.length - 1;

    try {
      await cleanups.pop()!();
    } catch {
      cleanupErrors.push(index);
    }
  }

  return {
    report: {
      status:
        failed || serializationErrors.length || cleanupErrors.length
          ? "failed"
          : "passed",
      steps: results,
      serializationErrors,
      cleanupErrors,
    },
    state,
  };
}
