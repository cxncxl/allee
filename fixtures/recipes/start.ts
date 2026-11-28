import { createServer } from "node:http";
import { once } from "node:events";
import { join } from "node:path";
import { open, writeFile } from "node:fs/promises";
import Allee from "allee";
import { serverState } from "../states/running-fixture.ts";

export const start = Allee.Recipe({
  id: "start",
  name: "Start",
  description: "Start the fixture",
  dependsOn: [],
  produces: serverState,
  async execute(context) {
    const closed = () =>
      writeFile(join(context.outputDirectory, "closed.txt"), "closed");
    const secret = "fixture-secret";
    if (process.env.ALLEE_FIXTURE_TRANSPORT === "file") {
      const path = join(context.outputDirectory, "fixture.txt");
      await writeFile(path, "ready");
      const file = await open(path);
      context.defer(async () => {
        await file.close();
        await closed();
      });
      return serverState.with({
        secret,
        async read() {
          const buffer = Buffer.alloc(5);
          const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
          return buffer.toString("utf8", 0, bytesRead);
        },
      });
    }

    const server = createServer((_request, reply) => reply.end("ready"));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    context.defer(async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      await closed();
    });
    return serverState.with({
      secret,
      async read() {
        const address = server.address();
        if (!address || typeof address === "string")
          throw new Error("Missing address");
        const result = await fetch(`http://127.0.0.1:${address.port}`);
        Allee.ensure(result.ok, "Fixture returned an HTTP error");
        return result.text();
      },
    });
  },
});
