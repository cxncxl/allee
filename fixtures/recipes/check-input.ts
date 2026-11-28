import Allee from "allee";
import { z } from "zod";
import { response } from "../states/http-response.ts";

export const checkInput = Allee.Recipe({
  id: "check-input",
  name: "Check input",
  description: "Verify the fixture response against a supplied expectation",
  inputs: { source: response },
  args: z.object({ expected: z.string().trim() }),

  async execute(context) {
    Allee.assert(
      context.inputs.source === context.args.expected,
      "Fixture response differed from the expectation",
    );
  },
});
