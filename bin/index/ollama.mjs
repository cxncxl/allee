import { CliError } from "../output.mjs";

const endpoint = "http://127.0.0.1:11434";

export function createOllama(fetchRequest = fetch) {
  async function request(path, method, body) {
    let response;
    try {
      response = await fetchRequest(endpoint + path, {
        method,
        redirect: "error",
        ...(body && {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
      });
    } catch {
      throw new CliError(
        "Could not reach local Ollama at 127.0.0.1:11434. Start Ollama and try again.",
      );
    }

    if (!response.ok) {
      throw new CliError(
        `Ollama ${method} ${path} failed (HTTP ${response.status})`,
      );
    }

    return response;
  }

  return {
    async models() {
      const response = await request("/api/tags", "GET");
      const result = await response.json().catch(() => null);
      if (!Array.isArray(result?.models)) {
        throw new CliError("Ollama returned invalid model metadata");
      }

      return result.models;
    },
    async embed(model, input) {
      const response = await request("/api/embed", "POST", {
        model,
        input,
        truncate: false,
      });
      const result = await response.json().catch(() => null);
      return result?.embeddings;
    },
    async install(model) {
      const response = await request("/api/pull", "POST", {
        model,
        stream: false,
      });
      const result = await response.json().catch(() => null);
      if (result?.status !== "success") {
        throw new CliError(`Ollama did not confirm installation of ${model}`);
      }
    },
    async uninstall(model) {
      await request("/api/delete", "DELETE", { model });
    },
  };
}
