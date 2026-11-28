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
  indexPath?: string;
  states: readonly AnyState[];
  recipes: readonly RecipeDefinition[];
}

type Diagnostic =
  | { kind: "invalid-argument-map" }
  | { kind: "unknown-argument-key" | "unexpected-arguments"; key: string }
  | (StepIdentity &
      (
        | { kind: "unknown-recipe" | "duplicate-step-id" | "invalid-step-id" }
        | {
            kind: "missing-input" | "ambiguous-input" | "invalid-input-binding";
            input: string;
            state: string;
            producers: string[];
            producerId?: string;
            reason?: "unknown" | "not-earlier" | "wrong-state" | "unavailable";
          }
        | { kind: "unknown-input"; input: string }
        | { kind: "invalid-input-map" }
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
  inputs,
  produces,
  args,
}: RecipeDefinition) {
  return {
    id,
    name,
    description,
    inputs: Object.fromEntries(
      Object.entries(inputs ?? {}).map(([name, state]) => [name, state.name]),
    ),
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
  private readonly registeredStates = new Set<AnyState>();

  readonly indexPath?: string;

  constructor({ states, recipes, indexPath }: EngineOptions) {
    this.indexPath = indexPath;
    this.states = [...states];
    const names = new Set<string>();

    for (const state of this.states) {
      if (names.has(state.name))
        throw new EngineRegistrationError(
          `Duplicate state name: ${state.name}`,
        );
      names.add(state.name);
      this.registeredStates.add(state);
    }

    for (const recipe of recipes) {
      if (this.recipes.has(recipe.id))
        throw new EngineRegistrationError(`Duplicate recipe ID: ${recipe.id}`);

      const references = Object.values(recipe.inputs ?? {});
      if (recipe.produces) references.push(recipe.produces);

      for (const state of references) {
        if (!this.registeredStates.has(state)) {
          throw new EngineRegistrationError(
            `Recipe ${recipe.id} references undeclared state: ${state.name}`,
          );
        }
      }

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
    const available = new Map<string, AnyState>();
    const identities = identifySteps(steps);
    const stepIds = new Map(
      identities.map((step) => [step.id ?? step.recipeId, step]),
    );
    const seenIds = new Set<string>();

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

      const stepId = id ?? recipeId;
      if (typeof stepId !== "string" || stepId.length === 0) {
        diagnostics.push({ ...identity, kind: "invalid-step-id" });
      } else if (seenIds.has(stepId)) {
        diagnostics.push({ ...identity, kind: "duplicate-step-id" });
      }
      seenIds.add(stepId);

      const recipe = this.recipes.get(recipeId);
      if (!recipe) {
        diagnostics.push({ ...identity, kind: "unknown-recipe" });
        continue;
      }

      const bindings = new Map<string, string>();
      const step = steps[identity.index];
      let supplied = typeof step === "string" ? undefined : step.inputs;
      if (
        supplied !== undefined &&
        (!supplied || typeof supplied !== "object" || Array.isArray(supplied))
      ) {
        diagnostics.push({ ...identity, kind: "invalid-input-map" });
        supplied = undefined;
      }

      const definitions = recipe.inputs ?? {};
      for (const input of Object.keys(supplied ?? {})) {
        if (!Object.hasOwn(definitions, input)) {
          diagnostics.push({ ...identity, kind: "unknown-input", input });
        }
      }

      for (const [input, state] of Object.entries(definitions)) {
        const producers = Array.from(available)
          .filter(([, output]) => output === state)
          .map(([id]) => id);

        if (supplied && Object.hasOwn(supplied, input)) {
          const producerId = supplied[input];
          const producer = stepIds.get(producerId);
          if (available.get(producerId) === state) {
            bindings.set(input, producerId);
          } else {
            const reason = !producer
              ? "unknown"
              : producer.index >= identity.index
                ? "not-earlier"
                : this.recipes.get(producer.recipeId)?.produces !== state
                  ? "wrong-state"
                  : "unavailable";
            diagnostics.push({
              ...identity,
              kind: "invalid-input-binding",
              input,
              state: state.name,
              producers,
              producerId,
              reason,
            });
          }
        } else if (producers.length === 1) {
          bindings.set(input, producers[0]);
        } else {
          diagnostics.push({
            ...identity,
            kind: producers.length ? "ambiguous-input" : "missing-input",
            input,
            state: state.name,
            producers,
          });
        }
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
        available.set(stepId, recipe.produces);
      }

      prepared.push({ identity, recipe, args: parsedArgs, bindings });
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
