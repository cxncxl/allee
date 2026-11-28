import { RunContext } from "./context.js";
import { runSequence } from "./runner.js";
import type { AnyState } from "./state.js";
import { Recipe, type RecipeDefinition } from "./recipe.js";

interface EngineOptions {
  states: readonly AnyState[];
  recipes: readonly RecipeDefinition[];
}

type Diagnostic =
  | { index: number; recipeId: string; kind: "unknown-recipe" }
  | {
      index: number;
      recipeId: string;
      kind: "missing-state";
      state: string;
      producers: string[];
    };

export function Engine(options: EngineOptions): EngineDefinition {
  return new EngineDefinition(options);
}

export namespace Engine {
  export const Context = RunContext;
  export type Context = RunContext;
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
      recipes: Array.from(
        this.recipes.values(),
        ({ id, name, description, dependsOn, produces }) => ({
          id,
          name,
          description,
          dependsOn: dependsOn.map((state) => state.name),
          produces: produces?.name ?? null,
        }),
      ),
    };
  }

  validate(steps: readonly string[]): Diagnostic[] {
    const available = new Set<AnyState>();
    const diagnostics: Diagnostic[] = [];

    for (const [index, recipeId] of steps.entries()) {
      const recipe = this.recipes.get(recipeId);
      if (!recipe) {
        diagnostics.push({ index, recipeId, kind: "unknown-recipe" });
        continue;
      }

      const missing = [...new Set(recipe.dependsOn)].filter(
        (state) => !available.has(state),
      );

      for (const state of missing) {
        diagnostics.push({
          index,
          recipeId,
          kind: "missing-state",
          state: state.name,
          producers: [...this.producers.get(state)!],
        });
      }

      if (missing.length === 0 && recipe.produces)
        available.add(recipe.produces);
    }

    return diagnostics;
  }

  async run(steps: readonly string[], outputDirectory: string) {
    const sequence = [...steps];

    if (this.validate(sequence).length)
      throw new Error("Invalid recipe sequence");

    return runSequence(sequence, this.recipes, outputDirectory);
  }
}
