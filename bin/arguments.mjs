import { CliError } from "./output.mjs";

const flagsByCommand = {
  list: ["-engine"],
  validate: ["-engine", "-steps"],
  run: ["-engine", "-steps", "-output"],
};

export function parseArguments([command, ...args]) {
  if (!Object.hasOwn(flagsByCommand, command)) {
    throw new CliError(
      "Usage: allee <list|validate|run> -engine <module> [-steps <JSON array>] [-output <directory>]",
    );
  }

  const required = flagsByCommand[command];
  const flags = new Map();

  for (let index = 0; index < args.length; index += 2) {
    const [flag, value] = args.slice(index, index + 2);
    if (
      !required.includes(flag) ||
      flags.has(flag) ||
      !value ||
      required.includes(value)
    ) {
      throw new CliError("Invalid or duplicate command option");
    }

    flags.set(flag, value);
  }

  for (const flag of required) {
    if (!flags.has(flag)) throw new CliError(`Missing option ${flag}`);
  }

  let steps;
  if (flags.has("-steps")) {
    try {
      steps = JSON.parse(flags.get("-steps"));
    } catch {
      throw new CliError("-steps must be a JSON array of recipe IDs");
    }

    if (
      !Array.isArray(steps) ||
      !steps.every((step) => typeof step === "string" && step.length > 0)
    ) {
      throw new CliError("-steps must be a JSON array of recipe IDs");
    }
  }

  return {
    command,
    enginePath: flags.get("-engine"),
    steps,
    output: flags.get("-output"),
  };
}
