import type { ZodType } from "zod";

export type Json =
  null | boolean | number | string | Json[] | { [key: string]: Json };

interface StateOptions<T, Input> {
  name: string;
  description: string;
  payloadSchema: ZodType<T, Input>;
  serialize?: (payload: NoInfer<T>) => Json;
}

export interface StateValue {
  readonly state: AnyState;
  readonly payload: unknown;
}

export class StateDefinition<T, Input = unknown> {
  constructor(private readonly options: StateOptions<T, Input>) {}

  get name() {
    return this.options.name;
  }

  get description() {
    return this.options.description;
  }

  with(payload: Input): StateValue {
    return { state: this, payload };
  }

  parse(payload: unknown): T {
    return this.options.payloadSchema.parse(payload);
  }

  exportValue(payload: unknown): Json | undefined {
    return this.options.serialize?.(payload as T);
  }

  get exportEnabled() {
    return this.options.serialize !== undefined;
  }
}

export type AnyState = Pick<
  StateDefinition<unknown>,
  "name" | "description" | "parse" | "exportValue" | "exportEnabled"
>;

export function State<T, Input>(
  options: StateOptions<T, Input>,
): StateDefinition<T, Input> {
  return new StateDefinition(options);
}
