import Allee from "allee";
import { z } from "zod";

export const serverState = Allee.State({
  name: "Running fixture",
  description: "Local HTTP server and its test credential",
  payloadSchema: z.object({
    secret: z.string(),
    read: z.custom<() => Promise<string>>(
      (value) => typeof value === "function",
    ),
  }),
});
