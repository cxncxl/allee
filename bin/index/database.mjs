import { randomUUID } from "node:crypto";
import { mkdir, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { CliError } from "../output.mjs";

export async function openIndex(path, options = {}) {
  const { DatabaseSync } = await import("node:sqlite");
  return new DatabaseSync(path, options);
}

export function encodeVector(vector) {
  const scale = vector.reduce(
    (max, value) => Math.max(max, Math.abs(value)),
    0,
  );
  const scaled = vector.map((value) => value / scale);
  const norm = Math.sqrt(scaled.reduce((sum, value) => sum + value * value, 0));
  const bytes = Buffer.alloc(vector.length * 4);
  scaled.forEach((value, index) => bytes.writeFloatLE(value / norm, index * 4));

  return bytes;
}

export async function writeIndex(path, rows, metadata) {
  const temporary = `${path}.${randomUUID()}.tmp`;

  try {
    await mkdir(dirname(path), { recursive: true });
    const database = await openIndex(temporary);
    try {
      database.exec(`
        BEGIN;
        CREATE TABLE metadata (
          version INTEGER NOT NULL, registryHash TEXT NOT NULL, model TEXT NOT NULL,
          modelDigest TEXT NOT NULL, dimensions INTEGER NOT NULL, count INTEGER NOT NULL
        ) STRICT;
        CREATE TABLE entries (
          id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('recipe', 'state')),
          vector BLOB NOT NULL, UNIQUE(kind, id)
        ) STRICT;
      `);
      const { version, registryHash, model, modelDigest, dimensions } =
        metadata;
      database
        .prepare("INSERT INTO metadata VALUES (?, ?, ?, ?, ?, ?)")
        .run(
          version,
          registryHash,
          model,
          modelDigest,
          dimensions,
          rows.length,
        );
      const insert = database.prepare(
        "INSERT INTO entries VALUES (?, ?, ?, ?)",
      );
      for (const { id, name, kind, vector } of rows)
        insert.run(id, name, kind, vector);

      database.exec("COMMIT");
    } finally {
      database.close();
    }

    await rename(temporary, path);
  } catch (cause) {
    throw new CliError(`Could not write SQLite index at ${path}`, { cause });
  } finally {
    await rm(temporary, { force: true }).catch(() => {});
  }
}
