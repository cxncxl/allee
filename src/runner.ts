import { AssertionFailure } from "./assertion.js";
import { RunContext, type RunData } from "./context.js";
import type { Json } from "./state.js";
import type { PreparedStep, StepIdentity } from "./steps.js";

type StepResult = StepIdentity &
  (
    | { status: "passed" | "skipped" }
    | { status: "failed"; error: string; failureKind: "assertion" }
    | {
        status: "failed";
        error: string;
        failureKind: "runtime";
        phase: "execute" | "returned-state" | "state-payload";
        details?: Readonly<Record<string, Json>>;
      }
  );

export async function runSequence(
  steps: readonly PreparedStep[],
  outputDirectory: string,
) {
  const data: RunData = { values: new Map(), cleanups: [] };
  const { values, cleanups } = data;
  const results: StepResult[] = [];
  let failed = false;

  for (const { identity, recipe, args } of steps) {
    if (failed) {
      results.push({ ...identity, status: "skipped" });
      continue;
    }

    const context = new RunContext(outputDirectory, args, data);
    let error = "Recipe execution failed";
    let phase: "execute" | "returned-state" | "state-payload" = "execute";

    try {
      const result = await recipe.execute(context);
      phase = "returned-state";
      error = "Recipe returned an unexpected state";

      if (recipe.produces) {
        if (result?.state !== recipe.produces) throw new Error(error);
        phase = "state-payload";
        error = "Recipe returned an invalid state payload";
        values.set(recipe.produces, recipe.produces.parse(result.payload));
      } else if (result !== undefined) {
        throw new Error(error);
      }

      results.push({ ...identity, status: "passed" });
    } catch (cause) {
      if (phase === "execute" && cause instanceof AssertionFailure) {
        results.push({
          ...identity,
          status: "failed",
          error: cause.message,
          failureKind: "assertion",
        });
      } else {
        const details = context.getDiagnostics();
        results.push({
          ...identity,
          status: "failed",
          error,
          failureKind: "runtime",
          phase,
          ...(Object.keys(details).length && { details }),
        });
      }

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
