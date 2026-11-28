import { toJSONSchema } from "zod";
import { RunContext } from "./context.js";
import { runSequence } from "./runner.js";
import type { AnyState } from "./state.js";
import { Recipe, type RecipeDefinition } from "./recipe.js";

import {
  identifySteps,
  type ArgumentMap,
  type PreparedStep,
  type Step,
  type StepIdentity,
} from "./steps.js";

interface EngineOptions {
  states: readonly AnyState[];
  recipes: readonly RecipeDefinition[];
}

type Diagnostic =
  | { kind: "invalid-argument-map" }
  | { kind: "unknown-argument-key" | "unexpected-arguments"; key: string }
  | (StepIdentity &
      (
        | { kind: "unknown-recipe" | "duplicate-step-id" | "invalid-step-id" }
        | { kind: "missing-state"; state: string; producers: string[] }
        | {
            kind: "invalid-arguments";
            issues: { path: string[]; code: string }[];
          }
      ));

function describeArgs(schema: NonNullable<RecipeDefinition["args"]>) {
  try {
    return toJSONSchema(schema, { io: "input" });
  } catch {
    return null;
  }
}

function describeRecipe({
  id,
  name,
  description,
  dependsOn,
  produces,
  args,
}: RecipeDefinition) {
  return {
    id,
    name,
    description,
    dependsOn: dependsOn.map((state) => state.name),
    produces: produces?.name ?? null,
    ...(args && { argsSchema: describeArgs(args) }),
  };
}

export function Engine(options: EngineOptions): EngineDefinition {
  return new EngineDefinition(options);
}

export namespace Engine {
  export const Context = RunContext;
  export type Context<Args = undefined> = RunContext<Args>;
}

export class EngineRegistrationError extends Error {}

export class EngineDefinition {
  private readonly states: readonly AnyState[];
  private readonly recipes = new Map<string, RecipeDefinition>();
  private readonly producers = new Map<AnyState, string[]>();

  constructor({ states, recipes }: EngineOptions) {
    this.states = [...states];
    const names = new Set<string>();

    for (const state of this.states) {
      if (names.has(state.name))
        throw new EngineRegistrationError(
          `Duplicate state name: ${state.name}`,
        );
      names.add(state.name);
      this.producers.set(state, []);
    }

    for (const recipe of recipes) {
      if (this.recipes.has(recipe.id))
        throw new EngineRegistrationError(`Duplicate recipe ID: ${recipe.id}`);

      const references = recipe.produces
        ? [...recipe.dependsOn, recipe.produces]
        : recipe.dependsOn;

      for (const state of references) {
        if (!this.producers.has(state)) {
          throw new EngineRegistrationError(
            `Recipe ${recipe.id} references undeclared state: ${state.name}`,
          );
        }
      }

      if (recipe.produces) this.producers.get(recipe.produces)!.push(recipe.id);
      this.recipes.set(recipe.id, Recipe(recipe));
    }
  }

  list() {
    return {
      states: this.states.map(({ name, description }) => ({
        name,
        description,
      })),
      recipes: Array.from(this.recipes.values(), describeRecipe),
    };
  }

  findRecipes(nameOrId: string) {
    const byId = this.recipes.get(nameOrId);
    if (byId) return [describeRecipe(byId)];

    return Array.from(this.recipes.values())
      .filter((recipe) => recipe.name === nameOrId)
      .map(describeRecipe);
  }

  validate(steps: readonly Step[], args?: ArgumentMap): Diagnostic[] {
    return this.prepareRun(steps, args).diagnostics;
  }

  prepareRun(steps: readonly Step[], args: ArgumentMap = {}) {
    const diagnostics: Diagnostic[] = [];
    const prepared: PreparedStep[] = [];
    const available = new Set<AnyState>();
    const identities = identifySteps(steps);
    const bareIds = new Set(
      identities
        .filter((step) => step.id === undefined)
        .map((step) => step.recipeId),
    );
    const explicitIds = new Set<string>();

    if (args === null || typeof args !== "object" || Array.isArray(args)) {
      diagnostics.push({ kind: "invalid-argument-map" });
      args = {};
    }

    const expected = new Map(
      identities.map((step) => [
        step.id ?? step.recipeId,
        this.recipes.get(step.recipeId),
      ]),
    );

    for (const key of Object.keys(args)) {
      if (!expected.has(key)) {
        diagnostics.push({ kind: "unknown-argument-key", key });
      } else if (expected.get(key) && !expected.get(key)?.args) {
        diagnostics.push({ kind: "unexpected-arguments", key });
      }
    }

    for (const identity of identities) {
      const { recipeId, id } = identity;
      const previousCount = diagnostics.length;

      if (id !== undefined) {
        if (typeof id !== "string" || id.length === 0) {
          diagnostics.push({ ...identity, kind: "invalid-step-id" });
        } else if (explicitIds.has(id) || bareIds.has(id)) {
          diagnostics.push({ ...identity, kind: "duplicate-step-id" });
        }
        explicitIds.add(id);
      }

      const recipe = this.recipes.get(recipeId);
      if (!recipe) {
        diagnostics.push({ ...identity, kind: "unknown-recipe" });
        continue;
      }

      for (const state of new Set(recipe.dependsOn)) {
        if (available.has(state)) continue;

        diagnostics.push({
          ...identity,
          kind: "missing-state",
          state: state.name,
          producers: [...this.producers.get(state)!],
        });
      }

      let parsedArgs: unknown;
      if (recipe.args) {
        const key = id ?? recipeId;
        try {
          const result = recipe.args.safeParse(
            Object.hasOwn(args, key) ? args[key] : undefined,
          );
          if (result.success) {
            parsedArgs = result.data;
          } else {
            diagnostics.push({
              ...identity,
              kind: "invalid-arguments",
              issues: result.error.issues.map(({ path, code }) => ({
                path: path.map(String),
                code,
              })),
            });
          }
        } catch {
          diagnostics.push({
            ...identity,
            kind: "invalid-arguments",
            issues: [{ path: [], code: "schema-execution-failed" }],
          });
        }
      }

      if (diagnostics.length === previousCount && recipe.produces) {
        available.add(recipe.produces);
      }

      prepared.push({ identity, recipe, args: parsedArgs });
    }

    const valid = diagnostics.length === 0;

    return {
      diagnostics,
      run(outputDirectory: string) {
        if (!valid) throw new Error("Invalid recipe sequence");
        return runSequence(prepared, outputDirectory);
      },
    };
  }

  async run(
    steps: readonly Step[],
    outputDirectory: string,
    args?: ArgumentMap,
  ) {
    return this.prepareRun(steps, args).run(outputDirectory);
  }
}
