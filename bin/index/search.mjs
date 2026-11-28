import { join } from "node:path";
import { CliError } from "../output.mjs";
import { encodeVector } from "./database.mjs";
import { readSelection } from "./models.mjs";
import { createOllama } from "./ollama.mjs";
import { modelDigest, readVerifiedIndex, validVectors } from "./registry.mjs";

export async function searchIndex(
  engine,
  { enginePath, query, kind, k = 5 },
  { cwd = process.cwd(), ollama = createOllama() } = {},
) {
  const { result, database, metadata } = await readVerifiedIndex(
    engine,
    enginePath,
    cwd,
    ollama,
  );

  if (result.status === "stale") {
    throw new CliError(
      `Index is stale (${result.reason}). Run allee index refresh with the same -engine.`,
    );
  }

  try {
    const filter = kind ? "WHERE kind = ?" : "";
    const parameters = kind ? [kind] : [];
    if (
      !database
        .prepare(`SELECT 1 FROM entries ${filter} LIMIT 1`)
        .get(...parameters)
    ) {
      return { results: [] };
    }

    const vectors = await ollama.embed(result.model, [query]);
    if (!validVectors(vectors, 1, metadata.dimensions)) {
      throw new CliError("Ollama returned an invalid query vector");
    }

    if (
      (await readSelection(join(cwd, ".allee"))) !== result.model ||
      modelDigest(await ollama.models(), result.model) !== metadata.modelDigest
    ) {
      throw new CliError(
        "The embedding model changed during search. Verify the index and try again.",
      );
    }

    const queryVector = encodeVector(vectors[0]);
    database.function("cosine_score", { deterministic: true }, (bytes) => {
      const vector = Buffer.from(
        bytes.buffer,
        bytes.byteOffset,
        bytes.byteLength,
      );
      let score = 0;
      for (let offset = 0; offset < vector.length; offset += 4) {
        score += vector.readFloatLE(offset) * queryVector.readFloatLE(offset);
      }
      return Math.max(-1, Math.min(1, score));
    });

    const results = database
      .prepare(
        `
      SELECT id, name, kind, cosine_score(vector) AS score
      FROM entries ${filter} ORDER BY score DESC, rowid LIMIT ?
    `,
      )
      .all(...parameters, k);
    return { results: results.map((row) => ({ ...row })) };
  } finally {
    database.close();
  }
}
