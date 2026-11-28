import { ensure } from "./assertion.js";
import { Engine } from "./engine.js";
import { State } from "./state.js";
import { Recipe } from "./recipe.js";

export { ensure, Engine, State, Recipe };
export { EngineDefinition, EngineRegistrationError } from "./engine.js";

interface AlleeApi {
  State: typeof State;
  Recipe: typeof Recipe;
  Engine: typeof Engine;
  ensure: typeof ensure;
}

export const Allee: AlleeApi = { State, Recipe, Engine, ensure };
export default Allee;
