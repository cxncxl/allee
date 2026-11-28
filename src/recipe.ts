import type { ZodType } from "zod";
import type { RunContext } from "./context.js";
import type { AnyState, StateValue } from "./state.js";

export type InputDefinitions = Readonly<Record<string, AnyState>>;
export type InputValues<Inputs extends InputDefinitions> = {
  readonly [Key in keyof Inputs]: ReturnType<Inputs[Key]["parse"]>;
};

export interface RecipeDefinition<
  Args = unknown,
  Inputs extends InputDefinitions = InputDefinitions,
  Output extends AnyState | undefined = AnyState | undefined,
> {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly inputs?: Inputs;
  readonly produces?: Output;
  readonly args?: ZodType<Args>;
  execute(
    context: RunContext<Args, InputValues<Inputs>>,
  ): Promise<StateValue | void>;
}

export function Recipe<
  Args = undefined,
  Inputs extends InputDefinitions = {},
  Output extends AnyState | undefined = undefined,
>(
  options: RecipeDefinition<Args, Inputs, Output>,
): RecipeDefinition<Args, Inputs, Output> {
  return Object.freeze({
    ...options,
    ...(options.inputs && { inputs: Object.freeze({ ...options.inputs }) }),
  });
}
