import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { CliError } from "../output.mjs";
import { readSelection } from "./models.mjs";
import { createOllama } from "./ollama.mjs";

import { encodeVector, openIndex, writeIndex } from "./database.mjs";

const version = 1;

function checksum(data) {
  return createHash("sha256").update(data).digest("hex");
}

export function modelDigest(models, name) {
  return models.find((entry) => (entry?.model ?? entry?.name) === name)?.digest;
}

export function validVectors(vectors, count, dimensions) {
  return (
    Array.isArray(vectors) &&
    vectors.length === count &&
    vectors.every(
      (vector) =>
        Array.isArray(vector) &&
        vector.length === dimensions &&
        dimensions > 0 &&
        vector.every(Number.isFinite) &&
        vector.some((value) => value !== 0),
    )
  );
}

async function verifyIndex(path, registryHash, settings, ollama) {
  const stale = (reason) => ({ result: { status: "stale", path, reason } });
  try {
    await stat(path);
  } catch (error) {
    if (error.code === "ENOENT") return stale("missing-index");
    throw new CliError(`Could not read index at ${path}`);
  }

  let database;
  let retain = false;
  try {
    let metadata;
    try {
      database = await openIndex(path, { readOnly: true });
      metadata = database.prepare("SELECT * FROM metadata").get();
      if (
        metadata?.version !== version ||
        !Number.isSafeInteger(metadata.dimensions) ||
        !Number.isSafeInteger(metadata.count) ||
        metadata.count < 0 ||
        (metadata.count === 0
          ? metadata.dimensions !== 0
          : metadata.dimensions <= 0) ||
        database
          .prepare(
            "SELECT COUNT(*) AS count FROM entries WHERE length(vector) = ?",
          )
          .get(metadata.dimensions * 4).count !== metadata.count ||
        database.prepare("SELECT COUNT(*) AS count FROM entries").get()
          .count !== metadata.count
      ) {
        return stale("invalid-index");
      }
    } catch {
      return stale("invalid-index");
    }

    if (registryHash !== metadata.registryHash)
      return stale("registry-changed");

    const model = await readSelection(settings);
    if (model !== metadata.model) return stale("model-changed");
    const digest = modelDigest(await ollama.models(), model);
    if (!digest || digest !== metadata.modelDigest)
      return stale("model-changed");

    retain = true;
    return { result: { status: "current", path, model }, database, metadata };
  } finally {
    if (!retain) database?.close();
  }
}

function indexContext(engine, enginePath, cwd) {
  if (typeof engine.indexPath !== "string" || !engine.indexPath.trim()) {
    throw new CliError("Set indexPath on the engine before using the index");
  }

  const path = resolve(dirname(resolve(cwd, enginePath)), engine.indexPath);
  const settings = join(cwd, ".allee");
  const registry = engine.list();
  const registryHash = checksum(JSON.stringify(registry));
  return { path, settings, registry, registryHash };
}

export async function readVerifiedIndex(engine, enginePath, cwd, ollama) {
  const { path, settings, registryHash } = indexContext(
    engine,
    enginePath,
    cwd,
  );
  return verifyIndex(path, registryHash, settings, ollama);
}

export async function manageIndex(
  action,
  engine,
  enginePath,
  { cwd = process.cwd(), ollama = createOllama() } = {},
) {
  if (action === "verify") {
    const { result, database } = await readVerifiedIndex(
      engine,
      enginePath,
      cwd,
      ollama,
    );
    database?.close();
    return result;
  }

  const { path, settings, registry, registryHash } = indexContext(
    engine,
    enginePath,
    cwd,
  );
  const model = await readSelection(settings);
  if (!model)
    throw new CliError(
      "Select an embedding model with allee index model use <model-name>",
    );
  const digest = modelDigest(await ollama.models(), model);
  if (!digest)
    throw new CliError(
      `Model ${model} is not available locally. Run allee index model install ${model}`,
    );

  const items = [
    ...registry.recipes.map(({ id, name, description }) => ({
      id,
      name,
      description,
      kind: "recipe",
    })),
    ...registry.states.map(({ name, description }) => ({
      id: name,
      name,
      description,
      kind: "state",
    })),
  ];
  const rows = [];
  let dimensions;
  for (let offset = 0; offset < items.length; offset += 32) {
    const batch = items.slice(offset, offset + 32);
    const texts = batch.map(
      ({ name, id, description }) => `${name}\n${id}\n${description}`,
    );
    const vectors = await ollama.embed(model, texts);
    dimensions ??= vectors?.[0]?.length;
    if (!validVectors(vectors, batch.length, dimensions)) {
      throw new CliError("Ollama returned invalid embedding vectors");
    }

    rows.push(
      ...batch.map(({ id, name, kind }, index) => ({
        id,
        name,
        kind,
        vector: encodeVector(vectors[index]),
      })),
    );
  }

  if (
    (await readSelection(settings)) !== model ||
    modelDigest(await ollama.models(), model) !== digest
  ) {
    throw new CliError(
      "The selected embedding model changed during refresh. Run refresh again.",
    );
  }

  await writeIndex(path, rows, {
    version,
    registryHash,
    model,
    modelDigest: digest,
    dimensions: dimensions ?? 0,
  });
  return { status: "refreshed", path, model, count: rows.length };
}
