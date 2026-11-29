import assert from "node:assert/strict";
import { test } from "node:test";
import { preferredAgentConfig, selectAgentConfig } from "../server/agent-config.ts";

test("uses the first usable provider and its default model from Paseo when no preference is given", async () => {
  const calls = [];
  const providers = {
    listAvailable: async () => ({
      providers: [
        { provider: "offline", available: false },
        { provider: "empty", available: true },
        { provider: "custom", available: true },
      ],
    }),
    listModels: async (provider, options) => {
      calls.push([provider, options.cwd]);
      return provider === "empty"
        ? { models: [{ id: "hidden", isSelectable: false }] }
        : { models: [{ id: "fallback" }, { id: "vendor/default", isDefault: true }] };
    },
  };
  assert.deepEqual(await selectAgentConfig(providers, "/workspace"), { provider: "custom/vendor/default" });
  assert.deepEqual(calls, [["empty", "/workspace"], ["custom", "/workspace"]]);
});

test("preserves preferred provider/model/thinking/mode and degrades gracefully when partially unavailable", async () => {
  const providers = {
    listAvailable: async () => ({
      providers: [
        { provider: "codex", available: true },
        { provider: "antigravity", available: true },
      ],
    }),
    listModels: async (provider) => provider === "codex"
      ? { models: [{ id: "lite/gpt-6.2-sol", isDefault: true }] }
      : { models: [{ id: "gemini-4-hydrogen", isDefault: false, thinkingOptions: [{ id: "high" }] }] },
    listModes: async () => ({ modes: [{ id: "default" }, { id: "full-access" }] }),
  };

  assert.deepEqual(
    await selectAgentConfig(providers, "/workspace", {
      provider: "antigravity",
      model: "gemini-4-hydrogen",
      thinkingOptionId: "high",
      modeId: "full-access",
    }),
    {
      provider: "antigravity/gemini-4-hydrogen",
      thinkingOptionId: "high",
      modeId: "full-access",
    },
  );

  // Invalid thinking/mode are dropped while keeping the preferred provider/model.
  assert.deepEqual(
    await selectAgentConfig(providers, "/workspace", {
      provider: "antigravity",
      model: "gemini-4-hydrogen",
      thinkingOptionId: "removed",
      modeId: "removed",
    }),
    { provider: "antigravity/gemini-4-hydrogen" },
  );

  // Unavailable preferred provider falls back to default catalog selection.
  assert.deepEqual(
    await selectAgentConfig(providers, "/workspace", {
      provider: "missing",
      model: "some-model",
      thinkingOptionId: "high",
      modeId: "full-access",
    }),
    { provider: "codex/lite/gpt-6.2-sol" },
  );
});

test("extracts preferred provider/model/thinking/mode from a previous agent snapshot", () => {
  assert.equal(preferredAgentConfig(null), null);
  assert.deepEqual(
    preferredAgentConfig({
      provider: "antigravity",
      model: "gemini-4-hydrogen",
      thinkingOptionId: "medium",
      effectiveThinkingOptionId: "high",
      currentModeId: "full-access",
      runtimeInfo: { provider: "antigravity", model: "gemini-4-hydrogen", thinkingOptionId: "low", modeId: "default" },
    }),
    {
      provider: "antigravity",
      model: "gemini-4-hydrogen",
      thinkingOptionId: "high",
      modeId: "full-access",
    },
  );
});
