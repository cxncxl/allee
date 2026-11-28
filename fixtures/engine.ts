import Allee from "allee";
import { check } from "./recipes/check.ts";
import { fail } from "./recipes/fail.ts";
import { start } from "./recipes/start.ts";
import { response } from "./states/http-response.ts";
import { serverState } from "./states/running-fixture.ts";

export default Allee.Engine({
  states: [serverState, response],
  recipes: [start, check, fail],
});
