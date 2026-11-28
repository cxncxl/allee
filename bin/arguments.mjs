import { parseModelCommand } from "./index/models.mjs";
import { CliError } from "./output.mjs";

const flagsByCommand = {
  list: ["-engine"],
  recipe: ["-engine"],
  index: ["-engine"],
  search: ["-engine", "-query"],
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
      "Usage: allee <list|validate|run> -engine <module> [-steps <JSON array>] [-output <directory>] [-args <JSON object>]\n       allee recipe get <name or id> -engine <module>\n       allee search -engine <module> -query <text> [-only-states|-only-recipes] [-k <count>]",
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
      : command === "search"
        ? [...required, "-k"]
        : required;
  const flags = new Map();

  const switches =
    command === "search" ? ["-only-states", "-only-recipes"] : [];
  for (let index = 0; index < args.length;) {
    const flag = args[index++];
    if (switches.includes(flag) && !flags.has(flag)) {
      flags.set(flag, true);
      continue;
    }

    const value = args[index++];
    if (
      !allowed.includes(flag) ||
      flags.has(flag) ||
      !value ||
      allowed.includes(value) ||
      switches.includes(value)
    ) {
      throw new CliError("Invalid or duplicate command option");
    }

    flags.set(flag, value);
  }

  if (flags.has("-only-states") && flags.has("-only-recipes")) {
    throw new CliError("Use only one of -only-states and -only-recipes");
  }

  for (const flag of required) {
    if (!flags.has(flag)) throw new CliError(`Missing option ${flag}`);
  }

  const query = flags.get("-query")?.trim();
  if (command === "search" && !query)
    throw new CliError("-query must not be empty");

  const rawK = flags.get("-k");
  const k = rawK === undefined ? undefined : Number(rawK);
  if (
    rawK !== undefined &&
    (!/^\d+$/.test(rawK) || !Number.isSafeInteger(k) || k < 1)
  ) {
    throw new CliError("-k must be a positive integer");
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
    query,
    k,
    kind: flags.has("-only-states")
      ? "state"
      : flags.has("-only-recipes")
        ? "recipe"
        : undefined,
    recipeArgs,
    recipeQuery,
    command,
    enginePath: flags.get("-engine"),
    steps,
    output: flags.get("-output"),
  };
}
