import { strict as assert } from "node:assert";
import { test } from "node:test";

test("uses the first usable provider and its default model from Paseo", async () => {
  const { selectAgentConfig } = await import("../server/agent-config.ts");
  const calls = [];
  const providers = {
    listAvailable: async () => ({ providers: [
      { provider: "offline", available: false }, { provider: "empty", available: true },
      { provider: "custom", available: true }, { provider: "other", available: true },
    ] }),
    listModels: async (provider, options) => {
      calls.push([provider, options.cwd]);
      return provider === "empty" ? { models: [{ id: "hidden", isSelectable: false }] } : {
        models: [{ id: "fallback" }, { id: "vendor/default", isDefault: true }],
      };
    },
  };
  assert.deepEqual(await selectAgentConfig(providers, "/workspace"), { provider: "custom/vendor/default" });
  assert.deepEqual(calls, [["empty", "/workspace"], ["custom", "/workspace"]]);
  await assert.rejects(selectAgentConfig({ ...providers, listAvailable: async () => ({ providers: [] }) }, "/workspace"), /BOT_AGENT_UNAVAILABLE/);
});
