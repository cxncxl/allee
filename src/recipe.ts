import type { ZodType } from "zod";
import type { RunContext } from "./context.js";
import type { AnyState, StateValue } from "./state.js";

export interface RecipeDefinition<Args = unknown> {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly dependsOn: readonly AnyState[];
  readonly produces?: AnyState;
  readonly args?: ZodType<Args>;
  execute(context: RunContext<Args>): Promise<StateValue | void>;
}

export function Recipe<Args = undefined>(
  options: RecipeDefinition<Args>,
): RecipeDefinition<Args> {
  return Object.freeze({
    ...options,
    dependsOn: Object.freeze([...options.dependsOn]),
  });
}
