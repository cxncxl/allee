import { parseModelCommand } from "./index/models.mjs";
import { CliError } from "./output.mjs";

const flagsByCommand = {
  list: ["-engine"],
  recipe: ["-engine"],
  index: ["-engine"],
  validate: ["-engine", "-steps"],
  run: ["-engine", "-steps", "-output"],
};

export function parseArguments([command, ...args]) {
  let indexAction;
  if (command === "index") {
    if (args[0] === "model") return parseModelCommand(args);
    [indexAction, ...args] = args;
    if (!["refresh", "verify"].includes(indexAction)) {
      throw new CliError(
        "Usage: allee index <refresh|verify> -engine <module> | allee index model <command>",
      );
    }
  }

  if (!Object.hasOwn(flagsByCommand, command)) {
    throw new CliError(
      "Usage: allee <list|validate|run> -engine <module> [-steps <JSON array>] [-output <directory>] [-args <JSON object>]\n       allee recipe get <name or id> -engine <module>",
    );
  }

  let recipeQuery;
  if (command === "recipe") {
    const [action, query, ...options] = args;
    if (action !== "get" || !query?.trim() || query === "-engine") {
      throw new CliError(
        "Usage: allee recipe get <name or id> -engine <module>",
      );
    }

    recipeQuery = query;
    args = options;
  }

  const required = flagsByCommand[command];
  const allowed =
    command === "validate" || command === "run"
      ? [...required, "-args"]
      : required;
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
            step.id.length > 0 &&
            (step.inputs === undefined ||
              (step.inputs &&
                typeof step.inputs === "object" &&
                !Array.isArray(step.inputs) &&
                Object.values(step.inputs).every(
                  (id) => typeof id === "string" && id.length > 0,
                ))),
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
    indexAction,
    recipeArgs,
    recipeQuery,
    command,
    enginePath: flags.get("-engine"),
    steps,
    output: flags.get("-output"),
  };
}
