import type { PaseoAgent, PaseoAgentConfig, PaseoProviderActions } from "@getpaseo/client";

export type PreferredAgentConfig = {
  provider: string;
  model?: string | null;
  thinkingOptionId?: string | null;
  modeId?: string | null;
};

type ProviderCatalog = Pick<PaseoProviderActions, "listAvailable" | "listModels"> &
  Partial<Pick<PaseoProviderActions, "listModes">>;

export function preferredAgentConfig(
  agent?: Pick<PaseoAgent, "provider" | "model" | "thinkingOptionId" | "effectiveThinkingOptionId" | "currentModeId" | "runtimeInfo"> | null,
): PreferredAgentConfig | null {
  if (!agent?.provider) return null;
  return {
    provider: agent.provider,
    model: agent.runtimeInfo?.model ?? agent.model ?? null,
    thinkingOptionId: agent.effectiveThinkingOptionId ?? agent.runtimeInfo?.thinkingOptionId ?? agent.thinkingOptionId ?? null,
    modeId: agent.currentModeId ?? agent.runtimeInfo?.modeId ?? null,
  };
}

async function pickModelConfig(
  providers: ProviderCatalog,
  provider: string,
  cwd: string,
  preferred?: PreferredAgentConfig | null,
): Promise<PaseoAgentConfig | null> {
  const { models, error } = await providers.listModels(provider, { cwd });
  if (error) return null;
  const selectable = models?.filter((model) => model.isSelectable !== false);
  if (!selectable?.length) return null;
  const requested = preferred?.model?.trim();
  const model = (requested
    ? selectable.find((item) => item.id === requested || item.aliases?.includes(requested))
    : undefined) ?? selectable.find((item) => item.isDefault) ?? selectable[0];
  if (!model) return null;
  const config: PaseoAgentConfig = { provider: `${provider}/${model.id}` };
  if (preferred) {
    const thinking = preferred.thinkingOptionId?.trim();
    if (thinking && model.thinkingOptions?.some((item) => item.id === thinking)) {
      config.thinkingOptionId = thinking;
    }
    const mode = preferred.modeId?.trim();
    if (mode && providers.listModes) {
      const { modes, error: modesError } = await providers.listModes(provider, { cwd });
      if (!modesError && modes?.some((item) => item.id === mode)) {
        config.modeId = mode;
      }
    }
  }
  return config;
}

export async function selectAgentConfig(
  providers: ProviderCatalog,
  cwd: string,
  preferred?: PreferredAgentConfig | null,
): Promise<PaseoAgentConfig> {
  const catalog = await providers.listAvailable();
  if (!catalog.error) {
    if (preferred?.provider && catalog.providers.some((item) => item.provider === preferred.provider && item.available)) {
      const config = await pickModelConfig(providers, preferred.provider, cwd, preferred);
      if (config) return config;
    }
    for (const { provider, available } of catalog.providers) {
      if (!available) continue;
      const config = await pickModelConfig(providers, provider, cwd);
      if (config) return config;
    }
  }
  throw new Error("BOT_AGENT_UNAVAILABLE");
}
