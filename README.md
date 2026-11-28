# Allee

Allee runs reusable TypeScript recipes for end-to-end validation. Each recipe declares the state it requires and the state it can produce. An agent can list those declarations, assemble a sequence, then validate it before running any recipe.

## Quick start

Use Node.js 22.21 or later. From this checkout, build the CLI and run the included HTTP fixture.

```sh
npm install
npm run build
node bin/allee.mjs list -engine ./fixtures/engine.ts
node bin/allee.mjs validate -engine ./fixtures/engine.ts -steps '["start","check"]'
node bin/allee.mjs run -engine ./fixtures/engine.ts -steps '["start","check"]' -output ./runs/first
```

When installed as a package, use `allee` in place of `node bin/allee.mjs`. Engine modules are trusted local ESM. Use Node's erasable TypeScript syntax in engine modules or compile them to ESM JavaScript before loading them.

## Author an engine

Use `Allee.State` for named payloads with a Zod payload schema such as `z.object({ id: z.string() })`. Use `Allee.Recipe` to declare a stable ID, prerequisites in `dependsOn`, and an optional output in `produces`. Return the declared output with `state.with(payload)`, or return nothing for an assertion-only recipe. Default-export `Allee.Engine({ states, recipes })` from your engine module. The [fixture](fixtures/engine.ts) shows a complete engine.

A recipe reads available payloads with `context.of(state)`, writes artifacts under `context.outputDirectory`, and registers cleanup with `context.defer(callback)`. Use `Allee.ensure(condition, message)` for assertion messages intended for the report.

Each run starts with empty state and needs a new output directory. `report.json` records step outcomes, and `state.json` includes only payloads with explicit serializers. Recipes manage their own credentials. Keep credentials out of assertion messages, serializers, and artifacts.

## Recipe arguments and diagnostics

Add an optional Zod `args` schema to a recipe and read its parsed output from `context.args`. Use synchronous schemas. The `list` command includes input JSON Schema where Zod can represent it, and `validate` checks arguments before recipes execute.

Use a runtime ID for each occurrence that needs separate input. A bare recipe ID uses that recipe ID as its argument key.

```sh
node bin/allee.mjs run -engine ./fixtures/engine.ts \
  -steps '["start","check",{"recipeId":"check-input","id":"first"},{"recipeId":"check-input","id":"second"}]' \
  -args '{"first":{"expected":" ready "},"second":{"expected":"ready"}}' \
  -output ./runs/with-args
```

Use `Allee.assert(condition, message)` for product assertions. The fixture's `check-input` recipe reports an assertion failure when the response differs from its input. The `runtime-error` recipe demonstrates `context.addDiagnostic(key, value)` to attach selected JSON details to a runtime failure. Keep secrets out of assertion messages and diagnostic details.

To inspect one recipe, use its ID or exact display name. The command prints the recipe's metadata as JSON, including the input schema when available. IDs take precedence over display names. For a shared display name, use one of the IDs in the error message.

```sh
allee recipe get check-input -engine ./fixtures/engine.ts
allee recipe get "Check input" -engine ./fixtures/engine.ts
```
