import type { RunContext } from "./context.js";
import type { AnyState, StateValue } from "./state.js";

export interface RecipeDefinition {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly dependsOn: readonly AnyState[];
  readonly produces?: AnyState;
  execute(context: RunContext): Promise<StateValue | void>;
}

export function Recipe(options: RecipeDefinition): RecipeDefinition {
  return Object.freeze({
    ...options,
    dependsOn: Object.freeze([...options.dependsOn]),
  });
}
