import { useRpc, useSubscription, useTranslation } from "@getpaseo/plugin/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { assistantChanges, assistantRpc } from "../shared/bots";
import { messages } from "./strings";

export function useAssistantData() {
  const invoke = useRpc(assistantRpc);
  const { t } = useTranslation(messages);
  const cache = useQueryClient();
  const [error, setError] = useState("");
  const call = async (input: Parameters<typeof invoke>[0]) => {
    const result = await invoke(input);
    if (result.error) throw new Error(result.error);
    return result;
  };
  function label(error: unknown) {
    const code = error instanceof Error ? error.message : "";
    if (code === "ASSISTANT_BUSY") return t("assistantBusy");
    if (code === "CODEX_UNAVAILABLE") return t("codexUnavailable");
    if (code === "SKILL_USER_OWNED") return t("userSkill");
    if (code === "MEMORY_CONFLICT") return t("stale");
    if (code === "PRIMARY_ASSISTANT") return t("protected");
    if (code === "SKILL_EXISTS") return t("duplicate");
    if (["INVALID_SKILL_SOURCE", "NO_SKILLS_FOUND", "AMBIGUOUS_SKILL_SOURCE", "INVALID_SKILL_RESOURCE"].includes(code)) return t("sourceError");
    if (code.startsWith("SCHEDULE_HOST_")) return t("taskUnavailable");
    if (code.endsWith("_NOT_FOUND")) return t("stale");
    return t("failed");
  }
  useSubscription(assistantChanges, {}, () => { void cache.invalidateQueries({ queryKey: ["assistants"] }); });
  const mutation = useMutation({ mutationFn: call });
  async function change(input: Parameters<typeof invoke>[0]) {
    setError("");
    try {
      const result = await mutation.mutateAsync(input);
      const updatedList = (input.op === "tasks" && result.tasks !== undefined) ||
        (input.op === "memory" && result.memories !== undefined) ||
        (input.op === "skills" && input.change.action !== "preview" && result.skills !== undefined);
      if (updatedList && "id" in input) {
        const queryKey = ["assistants", input.id, input.op];
        await cache.cancelQueries({ queryKey, exact: true });
        cache.setQueryData(queryKey, result);
      } else {
        void cache.invalidateQueries({ queryKey: ["assistants"] });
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

export function useAssistantList(data: AssistantData, hostId: string) {
  return useQuery({ queryKey: ["assistants", "list", hostId], queryFn: () => data.call({ op: "list" }), retry: false });
}
