import { useRpc, useSubscription, useTranslation } from "@getpaseo/plugin/client";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { assistantChanges, assistantRpc, type ChangeTarget } from "../shared/bots";
import { messages } from "./strings";

function refresh(cache: QueryClient, target: ChangeTarget) {
  const list = { queryKey: ["assistants", "list"] };
  if (target === "list") return cache.invalidateQueries(list);
  const area = target.area === "profile" ? "details" : target.area;
  const scope = ["assistants", target.id, area];
  const detail = cache.invalidateQueries({ queryKey: target.hostId ? [...scope, target.hostId] : scope });
  return target.area === "profile" ? Promise.all([detail, cache.invalidateQueries(list)]) : detail;
}

export function useAssistantChanges() {
  const cache = useQueryClient();
  return useSubscription(assistantChanges, {}, ({ target }) => {
    void refresh(cache, target);
  }).status === "live";
}

export function assistantErrorKey(code: string) {
  switch (code) {
    case "ASSISTANT_BUSY": return "assistantBusy";
    case "BOT_AGENT_UNAVAILABLE": return "botAgentUnavailable";
    case "SKILL_USER_OWNED": return "userSkill";
    case "MEMORY_CONFLICT": return "stale";
    case "MEMORY_ID_REQUIRED": return "stale";
    case "INVALID_EXPIRES_AT": return "invalidExpiresAt";
    case "REVIEW_NO_CHANGES": return "reviewNoChanges";
    case "TASK_CADENCE_UNSUPPORTED": return "reviewInvalidTiming";
    case "SKILL_EXISTS": return "duplicate";
    case "INVALID_SKILL_SOURCE":
    case "NO_SKILLS_FOUND":
    case "AMBIGUOUS_SKILL_SOURCE":
    case "INVALID_SKILL_RESOURCE": return "sourceError";
    case "TASK_AGENT_UNAVAILABLE": return "scheduleAgentUnavailable";
    case "TASK_MODE_REQUIRED": return "selectSchedulePermissions";
  }
  if (code.startsWith("SCHEDULE_HOST_")) return "taskUnavailable";
  return code.endsWith("_NOT_FOUND") ? "stale" : "failed";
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
    return t(assistantErrorKey(error instanceof Error ? error.message : ""));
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
      if (!live && failure instanceof Error && failure.message === "MEMORY_CONFLICT" && "id" in input) {
        await refresh(cache, { id: input.id, area: "details" });
      }
      setError(label(failure));
      return null;
    }
  }
  return { call, change, label, error, setError, pending: mutation.isPending, pendingInput: mutation.isPending ? mutation.variables : undefined, t };
}

export type AssistantData = ReturnType<typeof useAssistantData>;
export type AssistantResult = Awaited<ReturnType<AssistantData["call"]>>;

export function useAssistantList(data: AssistantData) {
  return useQuery({ queryKey: ["assistants", "list"], queryFn: () => data.call({ op: "list" }), retry: false, refetchInterval: 15_000 });
}
