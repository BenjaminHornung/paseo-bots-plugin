import { setTimeout as delay } from "node:timers/promises";
import type { PaseoAgent, PaseoAgentConfig, PaseoApi } from "@getpaseo/client";
import { EVENT_RUN_KEY, type EventRun, type EventTasks } from "./event-tasks.ts";
import type { EventTask } from "../shared/event-tasks.ts";

type WorkerOptions = {
  tasks: EventTasks;
  signal: AbortSignal;
  withDaemon<T>(work: (paseo: PaseoApi) => Promise<T>): Promise<T>;
  cancel(agentId: string): Promise<void>;
  bot(botId: string): Promise<{ chatId: string | null; cwd: string; name: string } | undefined>;
  workspace(paseo: PaseoApi, cwd: string): Promise<string>;
  config(paseo: PaseoApi, cwd: string, agent: EventRun["agent"]): Promise<PaseoAgentConfig>;
  report(run: EventRun): Promise<void>;
  notify(botId: string): void;
};
type Blocked = NonNullable<EventTask["blocked"]>;

function unavailable(error: unknown): Blocked | undefined {
  switch ((error as Error)?.message) {
    case "BOT_PROVIDER_UNAVAILABLE": return "BOT_PROVIDER_UNAVAILABLE";
    case "BOT_MODEL_UNAVAILABLE": return "BOT_MODEL_UNAVAILABLE";
    case "BOT_MODE_UNAVAILABLE": return "BOT_MODE_UNAVAILABLE";
    case "BOT_THINKING_UNAVAILABLE": return "BOT_THINKING_UNAVAILABLE";
  }
}

function belongs(agent: PaseoAgent, run: EventRun) {
  return agent.id === run.id && agent.metadata?.[EVENT_RUN_KEY] === run.id && agent.background;
}

export function createEventWorker({ tasks, signal, withDaemon, cancel, bot, workspace, config, report, notify }: WorkerOptions) {
  async function launch(paseo: PaseoApi, run: EventRun) {
    const owner = await bot(run.botId);
    if (!owner?.chatId) {
      await tasks.finish(run.id, "failed");
      return;
    }
    let selected;
    try {
      selected = await config(paseo, owner.cwd, run.agent);
    } catch (error) {
      const blocked = unavailable(error);
      if (!blocked) throw error;
      await tasks.finish(run.id, "failed", blocked);
      notify(run.botId);
      return;
    }
    const workspaceId = await workspace(paseo, owner.cwd);
    if (signal.aborted || !await tasks.claim(run.id, owner.chatId)) return;
    // The persisted claim is written before calling the daemon. An ambiguous
    // create is reconciled by ID on the next pass, without sending the prompt again.
    const waiting = new AbortController();
    let rejected = false;
    try {
      const handle = await Promise.race([
        paseo.workspaces.ref(workspaceId).agents.create({
          agentId: run.id, idempotencyKey: "bot-event:" + run.id,
          clientMessageId: run.messageId, background: true, config: selected,
          title: owner.name, prompt: run.prompt, metadata: { [EVENT_RUN_KEY]: run.id },
          onEvent: ({ phase }) => { if (phase === "failed") rejected = true; },
        }),
        delay(30_000, undefined, { signal: AbortSignal.any([signal, waiting.signal]), ref: false }).then(() => {
          throw new Error("EVENT_RUN_START_TIMEOUT");
        }),
      ]);
      if (handle.id !== run.id) throw new Error("EVENT_RUN_START_FAILED");
    } catch (error) {
      if (rejected) await tasks.finish(run.id, "failed");
      throw error;
    } finally {
      waiting.abort();
    }
    await tasks.started(run.id);
    notify(run.botId);
  }

  async function recover(paseo: PaseoApi, run: EventRun) {
    const handle = paseo.agents.ref(run.id);
    const agent = (await handle.refresh())?.agent;
    if (!agent || !belongs(agent, run)) {
      // A lost create response can precede the daemon making the Agent visible.
      if (!agent && run.phase === "starting" && Date.now() - Date.parse(run.startedAt ?? run.createdAt) < 120_000) return;
      await tasks.finish(run.id, "failed");
      return;
    }
    if (agent.pendingPermissions.length && !agent.archivedAt) {
      await tasks.permission(run.id);
      await cancel(run.id);
      return;
    }
    if (agent.status === "initializing" || agent.status === "running" || agent.activeTurn) return;
    const page = await handle.timeline.refetch({ direction: "tail", limit: 1, wholeTurns: true, projection: "canonical" });
    if (page.error) throw new Error(page.error);
    const completed = agent.status === "idle" && !agent.archivedAt && !agent.lastError && agent.attentionReason !== "error" &&
      page.entries.some(({ item }) => item.type === "user_message" && (item.clientMessageId === run.messageId || item.messageId === run.messageId)) &&
      page.entries.some(({ item }) => item.type === "assistant_message") && !page.entries.some(({ item }) => item.type === "error");
    await tasks.finish(run.id, completed ? "completed" : "failed");
  }

  return async function tick() {
    if (signal.aborted) return;
    const pending = await tasks.pending();
    if (!pending.length) return;
    await withDaemon(async (paseo) => {
      // Reconcile work the daemon may already have started before claiming new work.
      for (const run of pending.filter(({ phase }) => phase !== "queued").concat(pending.filter(({ phase }) => phase === "queued"))) {
        if (signal.aborted) return;
        try {
          if (run.phase === "queued") await launch(paseo, run);
          else if (run.phase === "finished") {
            await report(run);
            await tasks.reported(run.id);
            notify(run.botId);
          } else await recover(paseo, run);
        } catch (error) {
          if (!signal.aborted) console.warn("Could not reconcile Bot event run", run.id, error);
        }
      }
    });
  };
}
