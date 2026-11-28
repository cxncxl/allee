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

Use `Allee.State` for named payloads with a Zod payload schema such as `z.object({ id: z.string() })`. Use `Allee.Recipe` to declare a stable ID, named state prerequisites in `inputs`, and an optional output in `produces`. Return the declared output with `state.with(payload)`, or return nothing for an assertion-only recipe. Default-export `Allee.Engine({ states, recipes })` from your engine module. The [fixture](fixtures/engine.ts) shows a complete engine.

A recipe reads its bound payloads through `context.inputs` and can read the latest payload for a state with `context.of(state)`, writes artifacts under `context.outputDirectory`, and registers cleanup with `context.defer(callback)`. Use `Allee.ensure(condition, message)` for assertion messages intended for the report.

Each run starts with empty state and needs a new output directory. `report.json` records step outcomes, and `state.json` contains the latest payload per state type, and `states-by-step.json` contains payloads keyed by producer step ID. Both export only states with explicit serializers. Recipes manage their own credentials. Keep credentials out of assertion messages, serializers, and artifacts.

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

## Bind state to a producer

A recipe with `inputs: { source: response }` reads its payload through `context.inputs.source`. Allee infers the binding when exactly one earlier step produces that state. With multiple candidates, bind the input to a specific step in the graph.

```json
[
  "start",
  { "recipeId": "check", "id": "first" },
  { "recipeId": "check", "id": "second" },
  { "recipeId": "check-input", "id": "verify-first", "inputs": { "source": "first" } }
]
```

Each step has a unique ID. A bare step uses its recipe ID. For a recipe's output history, use `context.of(recipe).read()` to get a record keyed by step ID, or use `.at(id).read()`, `.first().read()`, or `.last().read()` for one payload.

## Local embedding models

Download and install Ollama for macOS, Windows, or Linux, then start it before running the model commands from your project root. [Ollama downloads](https://ollama.com/download)

```sh
allee index model list
allee index model install qwen3-embedding:0.6b
allee index model use qwen3-embedding:0.6b
allee index model uninstall qwen3-embedding:8b
```

Allee supports `qwen3-embedding:0.6b`, `qwen3-embedding:8b`, and `nomic-embed-text`. Installation adds the model to Ollama. Selection is stored per project in `.allee/model.json`. Add `.allee/` to your project's ignore file. Uninstall removes a model from the local Ollama installation, which may be shared by projects. If you remove the selected model, reinstall it or select another installed model.

## Build and verify the registry index

Set `indexPath` on the engine to enable indexing. Relative paths resolve from the engine file. Put the index in an ignored directory such as `.allee/`. Run the commands from the same project directory where you selected the model.

```sh
allee index refresh -engine ./fixtures/engine.ts
allee index verify -engine ./fixtures/engine.ts
```

Refresh generates local embeddings from the names, IDs, and descriptions in the recipe and state registry. The index is a single SQLite file containing binary embeddings and freshness metadata. Verify exits nonzero if the database is missing or invalid, the registry metadata changed, or the selected model changed. It checks the installed model digest through Ollama without generating embeddings.

## Search recipes and states

```sh
allee search -engine ./fixtures/engine.ts -query "verify an HTTP response"
allee search -engine ./fixtures/engine.ts -query "running server" -only-states
allee search -engine ./fixtures/engine.ts -query "check output" -only-recipes -k 3
```

Search checks the index for staleness and ranks matching entries by cosine similarity and returns up to five results by default. Use `-k <count>` to override the limit. Results include the ID, name, kind, and score. Use a recipe ID with `allee recipe get` to inspect the schema and input states.

Search uses an exact cosine-similarity scan of the SQLite index via the built-in Node SQLite module. If you have a JSON index from an earlier version, change `indexPath` to a `.sqlite` path and run `index refresh`. As registries grow, benchmark search latency and evaluate a vector database with approximate nearest neighbor (ANN) indexing. Compare recall against the exact scan before switching.
