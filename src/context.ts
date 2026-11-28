import type { AnyState, Json, StateDefinition } from "./state.js";

export interface ProducedState {
  recipeId: string;
  definition: AnyState;
  payload: unknown;
}

type Cleanup = () => void | Promise<void>;

export interface RunData {
  values: Map<string, ProducedState>;
  cleanups: Cleanup[];
}

const contextData = new WeakMap<RunContext<unknown, unknown>, RunData>();

export class RunContext<Args = undefined, Inputs = {}> {
  private readonly diagnosticDetails: Record<string, Json> =
    Object.create(null);

  constructor(
    readonly outputDirectory: string,
    readonly args: Args = undefined as Args,
    data: RunData = { values: new Map(), cleanups: [] },
    readonly inputs: Inputs = {} as Inputs,
  ) {
    contextData.set(this, data);
  }

  addDiagnostic(key: string, value: Json): void {
    this.diagnosticDetails[key] = JSON.parse(JSON.stringify(value));
  }

  getDiagnostics(): Readonly<Record<string, Json>> {
    return { ...this.diagnosticDetails };
  }

  of<T, Input>(state: StateDefinition<T, Input>): T;
  of<Output extends AnyState>(recipe: {
    id: string;
    produces?: Output;
  }): RecipeHistory<ReturnType<Output["parse"]>>;
  of(target: AnyState | { id: string; produces?: AnyState }): unknown {
    const { values } = contextData.get(this)!;

    if ("id" in target) {
      if (!target.produces)
        throw new Error(`Recipe ${target.id} produces no state`);

      const outputs = new Map<string, unknown>();
      for (const [id, value] of values) {
        if (value.recipeId === target.id) outputs.set(id, value.payload);
      }

      return new RecipeHistory(outputs);
    }

    for (const value of Array.from(values.values()).reverse()) {
      if (value.definition === target) return value.payload;
    }

    throw new Error(`Missing state: ${target.name}`);
  }

  defer(callback: Cleanup): void {
    contextData.get(this)!.cleanups.push(callback);
  }
}

class RecipeHistory<Payload> {
  constructor(private readonly outputs: ReadonlyMap<string, Payload>) {}

  read(): Readonly<Partial<Record<string, Payload>>> {
    return Object.fromEntries(this.outputs);
  }

  at(id: string) {
    return {
      read: (): Payload => {
        if (!this.outputs.has(id))
          throw new Error(`Missing producer step: ${id}`);
        return this.outputs.get(id)!;
      },
    };
  }

  first() {
    return this.endpoint(this.outputs.keys().next().value);
  }

  last() {
    return this.endpoint(Array.from(this.outputs.keys()).at(-1));
  }

  private endpoint(id: string | undefined) {
    return {
      read: (): Payload => {
        if (id === undefined)
          throw new Error("Recipe has no matching producer steps");
        return this.at(id).read();
      },
    };
  }
}
