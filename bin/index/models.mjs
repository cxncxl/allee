import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CliError } from "../output.mjs";
import { createOllama } from "./ollama.mjs";

const models = [
  "qwen3-embedding:0.6b",
  "qwen3-embedding:8b",
  "nomic-embed-text:latest",
];

export async function readSelection(directory) {
  try {
    const { model } = JSON.parse(
      await readFile(join(directory, "model.json"), "utf8"),
    );
    if (!models.includes(model)) throw new Error("Unsupported model");
    return model;
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw new CliError(
      "Could not read a valid model selection from .allee/model.json",
    );
  }
}

async function saveSelection(directory, model) {
  const temporary = join(directory, `model-${randomUUID()}.tmp`);
  try {
    await mkdir(directory, { recursive: true });
    await writeFile(temporary, JSON.stringify({ model }, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    await rename(temporary, join(directory, "model.json"));
  } catch {
    throw new CliError("Could not save model selection to .allee/model.json");
  } finally {
    await rm(temporary, { force: true }).catch(() => {});
  }
}

export function parseModelCommand([subject, action, name, ...extra]) {
  const takesName = ["install", "uninstall", "use"].includes(action);

  if (
    subject !== "model" ||
    (!takesName && action !== "list") ||
    takesName !== (name !== undefined) ||
    extra.length
  ) {
    throw new CliError(
      "Usage: allee index model list | allee index model <install|use|uninstall> <model-name>",
    );
  }

  const model = name?.toLowerCase();
  const canonical =
    model === "nomic-embed-text" ? "nomic-embed-text:latest" : model;
  if (takesName && !models.includes(canonical)) {
    throw new CliError(
      `Unsupported model. Choose one of: ${models.join(", ")}`,
    );
  }

  return { command: "index-model", action, model: canonical };
}

export async function manageModel(
  { action, model },
  { cwd = process.cwd(), ollama = createOllama() } = {},
) {
  const directory = join(cwd, ".allee");

  if (action === "install") {
    await ollama.install(model);
    return { model, status: "installed" };
  }

  const selected = await readSelection(directory);
  const installed = new Set(
    (await ollama.models()).map((entry) => entry?.model ?? entry?.name),
  );
  if (action === "list") {
    return {
      selected,
      models: models.map((name) => ({ name, installed: installed.has(name) })),
    };
  }

  if (!installed.has(model)) {
    throw new CliError(
      `Model ${model} is not installed. Run allee index model install ${model}`,
    );
  }

  if (action === "use") {
    await saveSelection(directory, model);
    return { model, status: "selected" };
  }

  await ollama.uninstall(model);
  return { model, status: "uninstalled" };
}
