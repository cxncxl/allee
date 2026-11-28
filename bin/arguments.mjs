import { CliError } from "./output.mjs";

const flagsByCommand = {
  list: ["-engine"],
  validate: ["-engine", "-steps"],
  run: ["-engine", "-steps", "-output"],
};

export function parseArguments([command, ...args]) {
  if (!Object.hasOwn(flagsByCommand, command)) {
    throw new CliError(
      "Usage: allee <list|validate|run> -engine <module> [-steps <JSON array>] [-output <directory>] [-args <JSON object>]",
    );
  }

  const required = flagsByCommand[command];
  const allowed = command === "list" ? required : [...required, "-args"];
  const flags = new Map();

  for (let index = 0; index < args.length; index += 2) {
    const [flag, value] = args.slice(index, index + 2);
    if (
      !allowed.includes(flag) ||
      flags.has(flag) ||
      !value ||
      allowed.includes(value)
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
      throw new CliError(
        "-steps must be a JSON array of recipe IDs or step objects",
      );
    }

    if (
      !Array.isArray(steps) ||
      !steps.every((step) =>
        typeof step === "string"
          ? step.length > 0
          : step &&
            typeof step.recipeId === "string" &&
            step.recipeId.length > 0 &&
            typeof step.id === "string" &&
            step.id.length > 0,
      )
    ) {
      throw new CliError(
        "-steps must be a JSON array of recipe IDs or step objects",
      );
    }
  }

  let recipeArgs;
  if (flags.has("-args")) {
    try {
      recipeArgs = JSON.parse(flags.get("-args"));
    } catch {
      throw new CliError("-args must be a JSON object");
    }

    if (
      !recipeArgs ||
      typeof recipeArgs !== "object" ||
      Array.isArray(recipeArgs)
    ) {
      throw new CliError("-args must be a JSON object");
    }
  }

  return {
    recipeArgs,
    command,
    enginePath: flags.get("-engine"),
    steps,
    output: flags.get("-output"),
  };
}
