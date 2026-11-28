import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

export const BOT_METADATA_KEY = "personal-assistants.bot-id";

export const portrait = z.enum(["bean", "square", "sprout", "pebble"]);
const botId = z.string().regex(/^(?:primary|[0-9a-f-]{36})$/);
const id = z.string().min(1).max(160);
const name = z.string().trim().min(1).max(80);
const content = z.string().trim().min(1).max(32_000);
const role = z.string().trim().max(16_000);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
export const profile = z.object({ name, role: role.optional(), portrait: portrait.optional(), color: color.optional() });
const profileResult = z.object({ name, role, portrait, color });
export const agentRef = z.object({ kind: z.literal("agent"), id, key: z.string(), hostId: id });
const memory = z.object({ id, text: z.string(), source: z.enum(["bot", "user"]), updated: z.string(), revision: z.number().int().positive() });
const bot = profileResult.extend({ id: botId, primary: z.boolean(), agentId: id.nullable(),
  unread: z.object({ id, failed: z.boolean() }).optional(),
  running: z.boolean().optional(),
});
const skillId = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64);
const skill = z.object({
  id: skillId, description: z.string(), body: z.string(), enabled: z.boolean(),
  source: z.enum(["bot", "user", "local", "github", "skills.sh"]),
  url: z.string().optional(), revision: z.string().optional(), canRestore: z.boolean().optional(),
});
const taskAgent = z.object({ provider: id, model: id.optional(), modeId: id.optional(), thinkingOptionId: id.optional() });
export type TaskAgent = z.infer<typeof taskAgent>;
export const unattendedModes = ["full-access", "bypassPermissions"] as const;
export const scheduledResult = z.object({
  name: z.string().nullable(), text: z.string(), state: z.enum(["completed", "failed", "permission"]),
});
export const SCHEDULE_RESULT_KIND = "bot-schedule-result";
const task = z.object({
  id, name: z.string().nullable(), prompt: z.string(), cron: z.string(),
  timezone: z.string(), status: z.string(), nextRunAt: z.string().nullable(), agent: taskAgent.optional(),
});
export const skillAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }),
  z.object({ action: z.literal("create"), id: skillId, description: z.string().trim().min(1).max(1024), body: content }),
  z.object({ action: z.literal("edit"), id: skillId, description: z.string().trim().min(1).max(1024), body: content }),
  z.object({ action: z.literal("toggle"), id: skillId, enabled: z.boolean() }),
  z.object({ action: z.literal("delete"), id: skillId }),
  z.object({ action: z.literal("restore"), id: skillId }),
  z.object({ action: z.literal("import"), source: z.string().trim().min(1).max(2048), selected: z.array(skillId).min(1).optional(), revision: z.string().regex(/^[a-f0-9]{40}$/).optional() }),
  z.object({ action: z.literal("preview"), source: z.string().trim().min(1).max(2048) }),
]);
export const memoryAction = z.object({ id: id.optional(), text: content.optional(), revision: z.number().int().positive().optional() });
export const taskAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }),
  z.object({ action: z.literal("save"), id: id.optional(), name: name.optional(), prompt: content,
    cron: z.string().trim().regex(/^\S+(?: +\S+){4}$/).max(100), timezone: z.string().trim().min(1).max(100), agent: taskAgent.optional() }),
  z.object({ action: z.literal("pause"), id }),
  z.object({ action: z.literal("resume"), id }),
  z.object({ action: z.literal("run"), id }),
  z.object({ action: z.literal("delete"), id }),
]);
export const assistantRpc = defineRpc({
  name: "assistants",
  input: z.discriminatedUnion("op", [
    z.object({ op: z.literal("list") }),
    z.object({ op: z.literal("create"), profile }),
    z.object({ op: z.literal("update"), id: botId, profile }),
    z.object({ op: z.literal("get"), id: botId }),
    z.object({ op: z.literal("delete"), id: botId }),
    z.object({ op: z.literal("open"), id: botId }),
    z.object({ op: z.literal("viewed"), id: botId, agentId: id, resultId: id }),
    z.object({ op: z.literal("memory"), id: botId, change: memoryAction }),
    z.object({ op: z.literal("skills"), id: botId, change: skillAction }),
    z.object({ op: z.literal("tasks"), id: botId, change: taskAction }),
  ]),
  output: z.object({
    bots: z.array(bot).optional(), bot: bot.optional(), agent: agentRef.optional(), memories: z.array(memory).optional(),
    skills: z.array(skill).optional(), tasks: z.array(task).optional(), error: z.string().optional(),
  }),
});
const changeTarget = z.union([z.literal("list"),
  z.object({ id: botId, area: z.enum(["profile", "details", "skills", "tasks"]) }),
]);
export type ChangeTarget = z.infer<typeof changeTarget>;
export const assistantChanges = defineSubscription({
  name: "assistant-changes", input: z.object({}),
  event: z.object({ changed: z.boolean(), target: changeTarget.optional() }),
});
export type Bot = z.infer<typeof bot>;
export type Memory = z.infer<typeof memory>;
export type Skill = z.infer<typeof skill>;
export type Task = z.infer<typeof task>;
