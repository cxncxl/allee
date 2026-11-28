import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { CliError, encode } from "../output.mjs";
import { readSelection } from "./models.mjs";
import { createOllama } from "./ollama.mjs";

const version = 1;

function checksum(data) {
  return createHash("sha256").update(data).digest("hex");
}

export function modelDigest(models, name) {
  return models.find((entry) => (entry?.model ?? entry?.name) === name)?.digest;
}

async function writeIndex(path, contents, lock) {
  const suffix = `.${randomUUID()}.tmp`;
  const indexTemp = path + suffix;
  const lockTemp = path + ".lock" + suffix;

  try {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(indexTemp, contents, { flag: "wx", mode: 0o600 });
    await writeFile(lockTemp, encode(lock), { flag: "wx", mode: 0o600 });
    await rename(indexTemp, path);
    await rename(lockTemp, path + ".lock");
  } catch {
    throw new CliError(`Could not write index at ${path}`);
  } finally {
    await Promise.allSettled([
      rm(indexTemp, { force: true }),
      rm(lockTemp, { force: true }),
    ]);
  }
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
  let contents;
  let lock;
  try {
    contents = await readFile(path);
    lock = JSON.parse(await readFile(path + ".lock", "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return stale("missing-index");
    if (error instanceof SyntaxError) return stale("invalid-lock");
    throw new CliError(`Could not read index at ${path}`);
  }

  if (lock?.version !== version || checksum(contents) !== lock.indexHash) {
    return stale("invalid-index");
  }
  if (registryHash !== lock.registryHash) return stale("registry-changed");

  const model = await readSelection(settings);
  if (model !== lock.model) return stale("model-changed");
  const digest = modelDigest(await ollama.models(), model);
  if (!digest || digest !== lock.modelDigest) return stale("model-changed");

  return { result: { status: "current", path, model }, contents, lock };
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
    return (await readVerifiedIndex(engine, enginePath, cwd, ollama)).result;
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
      ...batch.map(({ name, kind }, index) => ({
        name,
        kind,
        vector: vectors[index],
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

  const contents = encode(rows);
  await writeIndex(path, contents, {
    version,
    registryHash,
    indexHash: checksum(contents),
    model,
    modelDigest: digest,
    ids: items.map(({ id }) => id),
  });
  return { status: "refreshed", path, model, count: rows.length };
}
