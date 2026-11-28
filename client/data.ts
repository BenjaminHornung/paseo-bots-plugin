import { useRpc, useSubscription, useTranslation } from "@getpaseo/plugin/client";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { assistantChanges, assistantRpc, type ChangeTarget } from "../shared/bots";
import { messages } from "./strings";

function refresh(cache: QueryClient, target?: ChangeTarget) {
  if (!target) return cache.invalidateQueries({ queryKey: ["assistants"] });
  const list = { queryKey: ["assistants", "list"] };
  if (target === "list") return cache.invalidateQueries(list);
  const area = target.area === "profile" ? "details" : target.area;
  const detail = cache.invalidateQueries({ queryKey: ["assistants", target.id, area] });
  return target.area === "profile" ? Promise.all([detail, cache.invalidateQueries(list)]) : detail;
}

export function useAssistantChanges() {
  const cache = useQueryClient();
  return useSubscription(assistantChanges, {}, ({ changed, target }) => {
    if (changed) void refresh(cache, target);
  }).status === "live";
}

export function useAssistantData(live = false) {
  const invoke = useRpc(assistantRpc);
  const { t } = useTranslation(messages);
  const cache = useQueryClient();
  const [error, setError] = useState("");
  const call = useCallback(async (input: Parameters<typeof invoke>[0]) => {
    const result = await invoke(input);
    if (result.error) throw new Error(result.error);
    return result;
  }, [invoke]);
  function label(error: unknown) {
    const code = error instanceof Error ? error.message : "";
    if (code === "ASSISTANT_BUSY") return t("assistantBusy");
    if (code === "CODEX_UNAVAILABLE") return t("codexUnavailable");
    if (code === "SKILL_USER_OWNED") return t("userSkill");
    if (code === "MEMORY_CONFLICT") return t("stale");
    if (code === "PRIMARY_ASSISTANT") return t("protected");
    if (code === "SKILL_EXISTS") return t("duplicate");
    if (["INVALID_SKILL_SOURCE", "NO_SKILLS_FOUND", "AMBIGUOUS_SKILL_SOURCE", "INVALID_SKILL_RESOURCE"].includes(code)) return t("sourceError");
    if (code === "TASK_AGENT_UNAVAILABLE") return t("scheduleAgentUnavailable");
    if (code.startsWith("SCHEDULE_HOST_")) return t("taskUnavailable");
    if (code.endsWith("_NOT_FOUND")) return t("stale");
    return t("failed");
  }
  const mutation = useMutation({ mutationFn: call });
  async function change(input: Parameters<typeof invoke>[0]) {
    setError("");
    try {
      const result = await mutation.mutateAsync(input);
      if (!live) {
        // The normal refresh comes from the server event. Keep local edits visible if it is disconnected.
        switch (input.op) {
          case "create":
          case "delete": await refresh(cache, "list"); break;
          case "update": await refresh(cache, { id: input.id, area: "profile" }); break;
          case "memory": await refresh(cache, { id: input.id, area: "details" }); break;
          case "skills":
            if (input.change.action !== "preview") await refresh(cache, { id: input.id, area: "skills" });
            break;
          case "tasks": await refresh(cache, { id: input.id, area: "tasks" }); break;
        }
      }
      return result;
    } catch (failure) {
      setError(label(failure));
      return null;
    }
  }
  return { call, change, label, error, setError, pending: mutation.isPending, pendingInput: mutation.isPending ? mutation.variables : undefined, t };
}

export type AssistantData = ReturnType<typeof useAssistantData>;
export type AssistantResult = Awaited<ReturnType<AssistantData["call"]>>;

export function useAssistantList(data: AssistantData, hostId: string) {
  return useQuery({ queryKey: ["assistants", "list", hostId], queryFn: () => data.call({ op: "list" }), retry: false });
}
