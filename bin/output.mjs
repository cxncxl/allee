import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

export class CliError extends Error {}

export function emit(value) {
  process.stdout.write(encode(value));
}

export function encode(value) {
  return JSON.stringify(value, null, 2) + "\n";
}

export async function runWithOutput(prepared, output) {
  const outputDirectory = resolve(output);

  try {
    await mkdir(dirname(outputDirectory), { recursive: true });
    await mkdir(outputDirectory, { mode: 0o700 });
  } catch {
    throw new CliError("Could not create a fresh output directory");
  }

  const { report, state, statesByStep } = await prepared.run(outputDirectory);

  try {
    await writeFile(join(outputDirectory, "report.json"), encode(report), {
      mode: 0o600,
    });
    await writeFile(join(outputDirectory, "state.json"), encode(state), {
      mode: 0o600,
    });
    await writeFile(
      join(outputDirectory, "states-by-step.json"),
      encode(statesByStep),
      { mode: 0o600 },
    );
  } catch {
    throw new CliError("Could not write run output");
  }

  return report;
}
