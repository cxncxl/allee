import type { AnyState, Json, StateDefinition } from "./state.js";

type Cleanup = () => void | Promise<void>;

export interface RunData {
  values: Map<AnyState, unknown>;
  cleanups: Cleanup[];
}

const contextData = new WeakMap<RunContext<unknown>, RunData>();

export class RunContext<Args = undefined> {
  private readonly diagnosticDetails: Record<string, Json> =
    Object.create(null);

  constructor(
    readonly outputDirectory: string,
    readonly args: Args = undefined as Args,
    data: RunData = { values: new Map(), cleanups: [] },
  ) {
    contextData.set(this, data);
  }

  addDiagnostic(key: string, value: Json): void {
    this.diagnosticDetails[key] = JSON.parse(JSON.stringify(value));
  }

  getDiagnostics(): Readonly<Record<string, Json>> {
    return { ...this.diagnosticDetails };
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
