import type { RecipeDefinition } from "./recipe.js";

export type Step =
  | string
  | { recipeId: string; id: string; inputs?: Readonly<Record<string, string>> };
export type ArgumentMap = Readonly<Record<string, unknown>>;

export interface StepIdentity {
  index: number;
  recipeId: string;
  id?: string;
}

export interface PreparedStep {
  identity: StepIdentity;
  recipe: RecipeDefinition;
  args: unknown;
  bindings: ReadonlyMap<string, string>;
}

export function identifySteps(steps: readonly Step[]): StepIdentity[] {
  return steps.map((step, index) =>
    typeof step === "string"
      ? { index, recipeId: step }
      : { index, recipeId: step.recipeId, id: step.id },
  );
}
