import { join } from "node:path";
import { CliError } from "../output.mjs";
import { readSelection } from "./models.mjs";
import { createOllama } from "./ollama.mjs";
import { modelDigest, readVerifiedIndex, validVectors } from "./registry.mjs";

function readRows(contents, ids) {
  try {
    const rows = JSON.parse(contents.toString("utf8"));
    if (
      !Array.isArray(rows) ||
      !Array.isArray(ids) ||
      ids.length !== rows.length ||
      !rows.every(
        (row, index) =>
          typeof row?.name === "string" &&
          ["recipe", "state"].includes(row.kind) &&
          typeof ids[index] === "string",
      ) ||
      !validVectors(
        rows.map(({ vector }) => vector),
        rows.length,
        rows[0]?.vector?.length,
      )
    ) {
      throw new Error("Invalid rows");
    }

    return rows.map((row, index) => ({ ...row, id: ids[index] }));
  } catch {
    throw new CliError(
      "Index rows are invalid. Run allee index refresh with the same -engine.",
    );
  }
}

function unitVector(vector) {
  const scale = vector.reduce(
    (max, value) => Math.max(max, Math.abs(value)),
    0,
  );
  const scaled = vector.map((value) => value / scale);
  const norm = Math.sqrt(scaled.reduce((sum, value) => sum + value * value, 0));
  return scaled.map((value) => value / norm);
}

export async function searchIndex(
  engine,
  { enginePath, query, kind },
  { cwd = process.cwd(), ollama = createOllama() } = {},
) {
  const { result, contents, lock } = await readVerifiedIndex(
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

  const rows = readRows(contents, lock.ids).filter(
    (row) => !kind || row.kind === kind,
  );
  if (!rows.length) return { results: [] };

  const vectors = await ollama.embed(result.model, [query]);
  if (!validVectors(vectors, 1, rows[0].vector.length)) {
    throw new CliError("Ollama returned an invalid query vector");
  }

  if (
    (await readSelection(join(cwd, ".allee"))) !== result.model ||
    modelDigest(await ollama.models(), result.model) !== lock.modelDigest
  ) {
    throw new CliError(
      "The embedding model changed during search. Verify the index and try again.",
    );
  }

  const queryVector = unitVector(vectors[0]);
  const results = rows.map(({ id, name, kind, vector }) => {
    const dot = unitVector(vector).reduce(
      (sum, value, index) => sum + value * queryVector[index],
      0,
    );
    return { id, name, kind, score: Math.max(-1, Math.min(1, dot)) };
  });

  results.sort((a, b) => b.score - a.score);
  return { results };
}
