import Allee from "allee";
import { serverState } from "../states/running-fixture.ts";

export const fail = Allee.Recipe({
  id: "fail",
  name: "Fail",
  description: "Demonstrate an assertion failure",
  inputs: { source: serverState },
  async execute() {
    Allee.ensure(false, "Fixture assertion failed");
  },
});
