import Allee from "allee";
import { check } from "./recipes/check.ts";
import { checkInput } from "./recipes/check-input.ts";
import { fail } from "./recipes/fail.ts";
import { runtimeError } from "./recipes/runtime-error.ts";
import { start } from "./recipes/start.ts";
import { response } from "./states/http-response.ts";
import { serverState } from "./states/running-fixture.ts";

export default Allee.Engine({
  indexPath: "../.allee/fixture-index.sqlite",
  states: [serverState, response],
  recipes: [start, check, fail, checkInput, runtimeError],
});
