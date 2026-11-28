import Allee from "allee";
import { z } from "zod";

export const response = Allee.State({
  name: "HTTP response",
  description: "Verified fixture response",
  payloadSchema: z.string(),
  serialize: (value) => value,
});
