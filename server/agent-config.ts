import type { PaseoProviderActions } from "@getpaseo/client";

export async function selectAgentConfig(providers: Pick<PaseoProviderActions, "listAvailable" | "listModels">, cwd: string) {
  const catalog = await providers.listAvailable();
  if (!catalog.error) {
    for (const { provider, available } of catalog.providers) {
      if (!available) continue;
      const { models, error } = await providers.listModels(provider, { cwd });
      if (error) continue;
      const selectable = models?.filter((model) => model.isSelectable !== false);
      const model = selectable?.find((item) => item.isDefault) ?? selectable?.[0];
      if (model) return { provider: `${provider}/${model.id}` };
    }
  }
  throw new Error("BOT_AGENT_UNAVAILABLE");
}
