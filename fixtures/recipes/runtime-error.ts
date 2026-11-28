import Allee from "allee";

export const runtimeError = Allee.Recipe({
  id: "runtime-error",
  name: "Runtime error",
  description: "Demonstrate a runtime failure with selected diagnostic details",
  dependsOn: [],

  async execute(context) {
    context.addDiagnostic("operation", "fixture setup");
    throw new Error("internal fixture error");
  },
});
