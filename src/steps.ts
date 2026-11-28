import type { RecipeDefinition } from "./recipe.js";

export type Step = string | { recipeId: string; id: string };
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
}

export function identifySteps(steps: readonly Step[]): StepIdentity[] {
  return steps.map((step, index) =>
    typeof step === "string"
      ? { index, recipeId: step }
      : { index, recipeId: step.recipeId, id: step.id },
  );
}
