import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import Allee from "allee";
import { response } from "../states/http-response.ts";
import { serverState } from "../states/running-fixture.ts";

export const check = Allee.Recipe({
  id: "check",
  name: "Check",
  description: "Check the response",
  inputs: { source: serverState },
  produces: response,
  async execute(context) {
    const body = await context.inputs.source.read();
    Allee.ensure(body === "ready", "Fixture response was incorrect");
    await writeFile(join(context.outputDirectory, "response.txt"), body);
    return response.with(body);
  },
});
