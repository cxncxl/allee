import type { AnyState, StateDefinition } from "./state.js";

type Cleanup = () => void | Promise<void>;

export const contextData = new WeakMap<
  RunContext,
  {
    values: Map<AnyState, unknown>;
    cleanups: Cleanup[];
  }
>();

export class RunContext {
  constructor(readonly outputDirectory: string) {
    contextData.set(this, { values: new Map(), cleanups: [] });
  }

  of<T, Input>(state: StateDefinition<T, Input>): T {
    const { values } = contextData.get(this)!;

    if (!values.has(state)) throw new Error(`Missing state: ${state.name}`);

    return values.get(state) as T;
  }

  defer(callback: Cleanup): void {
    contextData.get(this)!.cleanups.push(callback);
  }
}
