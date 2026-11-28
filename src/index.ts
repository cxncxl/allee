import { assert, ensure } from "./assertion.js";
import { Engine } from "./engine.js";
import { State } from "./state.js";
import { Recipe } from "./recipe.js";

export { assert, ensure, Engine, State, Recipe };
export { EngineDefinition, EngineRegistrationError } from "./engine.js";

export { AssertionFailure } from "./assertion.js";
export type { ArgumentMap, Step } from "./steps.js";

interface AlleeApi {
  State: typeof State;
  Recipe: typeof Recipe;
  Engine: typeof Engine;
  assert: typeof assert;
  ensure: typeof ensure;
}

export const Allee: AlleeApi = { State, Recipe, Engine, assert, ensure };
export default Allee;
