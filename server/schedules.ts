import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { createHostClient } from "@getpaseo/client/node";
import type { z } from "zod";
import type { Task, TaskAgent, taskAction } from "../shared/bots";

type Client = ReturnType<typeof createHostClient>;
type Schedule = NonNullable<Awaited<ReturnType<Client["scheduleInspect"]>>["schedule"]>;
type ScheduleSummary = Awaited<ReturnType<Client["scheduleList"]>>["schedules"][number];
type Daemon = Pick<Client, "scheduleList" | "scheduleInspect" | "scheduleCreate" | "scheduleUpdate" |
  "schedulePause" | "scheduleResume" | "scheduleRunOnce" | "scheduleDelete">;
const exec = promisify(execFile);

async function localEndpoint(home: string) {
  const args = ["daemon", "status", "--home", home, "--json"];
  const options = { timeout: 8_000 };
  const { stdout } = await exec("paseo", args, options).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT" || process.platform !== "darwin") throw error;
    return exec("/Applications/Paseo.app/Contents/Resources/bin/paseo", args, options);
  });
  const status = JSON.parse(stdout) as { listen?: unknown; daemonVersion?: unknown };
  if (typeof status.daemonVersion !== "string" || !status.daemonVersion.startsWith("0.17.")) {
    throw new Error("SCHEDULE_HOST_VERSION");
  }
  if (typeof status.listen !== "string") throw new Error("SCHEDULE_HOST_UNAVAILABLE");
  let connection = status.listen;
  if (/^(0\.0\.0\.0|localhost):\d+$/.test(connection)) connection = connection.replace(/^[^:]+/, "127.0.0.1");
  if (!/^(?:127\.0\.0\.1|\[::1\]):\d+$/.test(connection) &&
      !(connection.startsWith("unix://") && connection.slice(7).startsWith(home + "/"))) {
    throw new Error("SCHEDULE_HOST_UNAVAILABLE");
  }
  return connection;
}

export function localDaemon(home: string) {
  let endpoint: Promise<string> | undefined;
  async function connect() {
    endpoint ??= localEndpoint(home);
    const address = endpoint;
    let client: Client | undefined;
    try {
      client = createHostClient(await address, {
        clientId: randomUUID(), clientType: "cli", appVersion: "0.17.5", connectTimeoutMs: 8_000,
        reconnect: { enabled: false },
        localCredential: async () => (await readFile(join(home, "local-credential"), "utf8").catch(() => "")).trim() || undefined,
      });
      await client.connect();
      return client;
    } catch (error) {
      if (endpoint === address) endpoint = undefined;
      await client?.close();
      throw error;
    }
  }
  return async function withLocalDaemon<T>(work: (client: Client) => Promise<T>) {
    const cached = endpoint !== undefined;
    const client = await connect().catch((error) => {
      if (!cached) throw error;
      return connect();
    });
    try {
      return await work(client);
    } finally {
      await client.close();
    }
  };
}

function checked<T extends { error?: string | null }>(result: T) {
  if (result.error) throw new Error("TASK_OPERATION_FAILED", { cause: result.error });
  return result;
}

export type TaskOwner = {
  agentIds: readonly string[];
  directory?: string;
  scheduleIds?: string[];
  setSchedule?(id: string, owned: boolean): Promise<unknown>;
};

function belongsTo({ id, target }: Pick<Schedule, "id" | "target">, owner: TaskOwner) {
  if (target.type === "agent") return owner.agentIds.includes(target.agentId);
  return target.config.cwd === owner.directory && owner.scheduleIds?.includes(id) === true;
}

async function ownedTask(client: Daemon, owner: TaskOwner, id: string) {
  const record = (await client.scheduleInspect({ id })).schedule;
  if (!record || !belongsTo(record, owner)) throw new Error("TASK_NOT_FOUND");
  return record;
}

async function listOwned(client: Daemon, owner: TaskOwner) {
  const { schedules } = checked(await client.scheduleList());
  return schedules.filter((schedule) => belongsTo(schedule, owner));
}

function selectAgent({ provider, model, modeId, thinkingOptionId }: TaskAgent): TaskAgent {
  return { provider, ...(model ? { model } : {}), ...(modeId ? { modeId } : {}),
    ...(thinkingOptionId ? { thinkingOptionId } : {}) };
}

function task(record: ScheduleSummary): Task {
  const cadence = record.cadence;
  return {
    id: record.id, name: record.name ?? null, prompt: record.prompt, status: record.status,
    cron: cadence.type === "cron" ? cadence.expression : "",
    timezone: cadence.type === "cron" ? cadence.timezone ?? "UTC" : "UTC",
    nextRunAt: record.nextRunAt ?? null,
    ...(record.target.type === "new-agent" ? { agent: selectAgent(record.target.config) } : {}),
  };
}

type SaveTask = Extract<z.infer<typeof taskAction>, { action: "save" }>;

async function saveTask(client: Daemon, owner: TaskOwner, input: SaveTask, previous?: Schedule) {
  const fields = { name: input.name ?? null, prompt: input.prompt,
    cadence: { type: "cron" as const, expression: input.cron, timezone: input.timezone } };
  if (previous && (previous.target.type === "new-agent" || !input.agent)) {
    const config = input.agent;
    checked(await client.scheduleUpdate({
      id: previous.id, ...fields,
      newAgentConfig: config ? { provider: config.provider, model: config.model ?? null,
        modeId: config.modeId ?? null, thinkingOptionId: config.thinkingOptionId ?? null } : undefined,
    }));
    return;
  }
  if (previous?.status === "completed") throw new Error("TASK_OPERATION_FAILED");
  if (!input.agent || !owner.directory || !owner.scheduleIds || !owner.setSchedule) throw new Error("TASK_AGENT_UNAVAILABLE");
  const cwd = owner.directory;
  await mkdir(cwd, { recursive: true, mode: 0o700 });
  const wasActive = previous?.status === "active";
  if (previous && wasActive) checked(await client.schedulePause({ id: previous.id }));
  let replacement: ScheduleSummary | null | undefined;
  try {
    replacement = checked(await client.scheduleCreate({
      ...fields,
      target: { type: "new-agent", config: { ...input.agent, cwd, title: input.name, archiveOnFinish: true } },
      ...(previous?.expiresAt ? { expiresAt: previous.expiresAt } : {}),
      ...(previous?.maxRuns ? { maxRuns: Math.max(1, previous.maxRuns - previous.runs.length) } : {}),
    })).schedule;
    if (!replacement) throw new Error("TASK_OPERATION_FAILED");
    await owner.setSchedule(replacement.id, true);
    owner.scheduleIds.push(replacement.id);
    if (previous) {
      if (!wasActive) checked(await client.schedulePause({ id: replacement.id }));
      checked(await client.scheduleDelete({ id: previous.id }));
    }
  } catch (error) {
    if (replacement) {
      await client.scheduleDelete({ id: replacement.id }).catch(() => {});
      await owner.setSchedule(replacement.id, false).catch(() => {});
    }
    if (previous && wasActive) await client.scheduleResume({ id: previous.id }).catch(() => {});
    throw error;
  }
}

export async function editTask(client: Daemon, owner: TaskOwner, input: z.infer<typeof taskAction>) {
  const previous = input.action !== "list" && input.id ? await ownedTask(client, owner, input.id) : undefined;
  switch (input.action) {
    case "save": await saveTask(client, owner, input, previous); break;
    case "pause": checked(await client.schedulePause({ id: input.id })); break;
    case "resume": checked(await client.scheduleResume({ id: input.id })); break;
    case "run": {
      const result = checked(await client.scheduleRunOnce({ id: input.id }));
      const latest = result.schedule?.runs.at(-1);
      if (latest?.status === "failed") throw new Error("TASK_OPERATION_FAILED", { cause: latest.error });
      break;
    }
    case "delete":
      checked(await client.scheduleDelete({ id: input.id }));
      if (previous?.target.type === "new-agent") await owner.setSchedule?.(input.id, false);
      break;
  }
  return (await listOwned(client, owner)).map(task);
}

export async function removeTasks(client: Daemon, owner: TaskOwner) {
  for (const schedule of await listOwned(client, owner)) checked(await client.scheduleDelete({ id: schedule.id }));
}

export async function moveTasks(client: Daemon, from: string, to: string, bind: () => Promise<void>) {
  const owner = { agentIds: [from] };
  const candidates = (await listOwned(client, owner)).filter((item) => item.status === "active" || item.status === "paused");
  const previous = (await Promise.all(candidates.map(async ({ id }) => checked(await client.scheduleInspect({ id })).schedule)))
    .filter((item): item is Schedule => Boolean(item && belongsTo(item, owner) && (item.status === "active" || item.status === "paused")));
  const replacements: { id: string; active: boolean }[] = [];
  const paused: string[] = [];
  try {
    for (const item of previous) {
      if (item.cadence.type !== "cron") throw new Error("TASK_CADENCE_UNSUPPORTED");
      if (item.status === "active") {
        checked(await client.schedulePause({ id: item.id }));
        paused.push(item.id);
      }
      const result = checked(await client.scheduleCreate({
        name: item.name, prompt: item.prompt, cadence: item.cadence, target: { type: "agent", agentId: to },
        maxRuns: item.maxRuns == null ? undefined : Math.max(1, item.maxRuns - item.runs.length),
        expiresAt: item.expiresAt ?? undefined,
      }));
      if (!result.schedule) throw new Error("TASK_OPERATION_FAILED");
      replacements.push({ id: result.schedule.id, active: item.status === "active" });
      checked(await client.schedulePause({ id: result.schedule.id }));
    }
    for (const item of replacements) if (item.active) checked(await client.scheduleResume({ id: item.id }));
    await bind();
  } catch (error) {
    await Promise.allSettled(replacements.map(({ id }) => client.scheduleDelete({ id })));
    await Promise.allSettled(paused.map((id) => client.scheduleResume({ id })));
    throw error;
  }
  for (const item of previous) await client.scheduleDelete({ id: item.id });
}
