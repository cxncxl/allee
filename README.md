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
