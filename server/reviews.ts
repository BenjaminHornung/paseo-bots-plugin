import { randomUUID } from "node:crypto";
import type { Profile, ReviewDraft, SkillManagementReview, TaskChangeReview } from "../shared/bots";
import { createSerialQueue } from "./serial-queue.ts";
import { createSkills } from "./skills.ts";
import { newProfile, type createStore } from "./store.ts";

type SkillInput = { id: string; description: string; body: string };
type ManagedReview = {
  preview: SkillManagementReview | TaskChangeReview;
  revision?: string;
  apply(): Promise<void>;
};
export type ReviewInput = { replace?: string } & (
  | { kind: "bot.create"; profile: Pick<Profile, "name"> & Partial<Profile> }
  | { kind: "bot.edit"; targetId: string; profile: Partial<Profile> }
  | { kind: "skill.create" | "skill.edit"; skill: SkillInput }
  | { kind: "skill.manage" | "task.change"; target: string; prepare(): Promise<ManagedReview> }
);

function profileOf({ name, role, portrait, color, delegationNote, agentConfig }: Profile): Profile {
  return { name, role, portrait, color,
    ...(delegationNote !== undefined && { delegationNote }), ...(agentConfig !== undefined && { agentConfig }) };
}

export function reviewName(draft: ReviewDraft) {
  if ("skill" in draft) return draft.skill;
  if (draft.kind === "skill.manage") return draft.skills.map(({ id }) => id).join(", ");
  if (draft.kind === "task.change") {
    const schedule = draft.after ?? draft.before;
    return schedule?.name ?? schedule?.cron ?? draft.targetId ?? "";
  }
  return draft.after.name;
}

export function createReviews(store: ReturnType<typeof createStore>, root: string) {
  const pending = new Map<string, { botId: string; agentId: string; input: ReviewInput; draft: ReviewDraft; managed?: ManagedReview }>();
  const discarded = new Map<string, { botId: string; agentId: string; draft: ReviewDraft }>();
  const serialize = createSerialQueue();

  function get(botId: string, agentId: string, id: string) {
    const entry = pending.get(id);
    if (!entry || entry.botId !== botId || entry.agentId !== agentId) throw new Error("REVIEW_NOT_FOUND");
    return entry;
  }

  async function prepare(botId: string, agentId: string, input: ReviewInput, managed?: ManagedReview): Promise<ReviewDraft> {
    const id = randomUUID();
    let draft: ReviewDraft;
    switch (input.kind) {
      case "bot.create":
        draft = { id, kind: input.kind, after: newProfile(input.profile) };
        break;
      case "bot.edit": {
        const before = profileOf(await store.get(input.targetId));
        const after = { ...before, ...input.profile };
        if (JSON.stringify(before) === JSON.stringify(after)) throw new Error("REVIEW_NO_CHANGES");
        draft = { id, kind: input.kind, before, after };
        break;
      }
      case "skill.create":
      case "skill.edit": {
        const skills = createSkills(store.workspace(botId), root);
        const { before, after } = await skills.previewWrite(input.skill, input.kind === "skill.create");
        if (before === after) throw new Error("REVIEW_NO_CHANGES");
        const owner = (await store.get(botId)).name;
        draft = input.kind === "skill.create" ? { id, kind: input.kind, skill: input.skill.id, owner, after }
          : { id, kind: input.kind, skill: input.skill.id, owner, before, after };
        break;
      }
      case "skill.manage":
      case "task.change":
        managed ??= await input.prepare();
        draft = { id, ...managed.preview };
        break;
    }
    pending.set(id, { botId, agentId, input, draft, managed });
    return draft;
  }

  return {
    target: (botId: string, agentId: string, id: string) => {
      const { input } = get(botId, agentId, id);
      return input.kind === "bot.edit" ? input.targetId : undefined;
    },
    list: (botId: string, agentId: string) => Array.from(pending.values())
      .filter((entry) => entry.botId === botId && entry.agentId === agentId)
      .map(({ draft }) => draft),
    listDiscarded: (botId: string, agentId: string) => Array.from(discarded.values())
      .filter((entry) => entry.botId === botId && entry.agentId === agentId)
      .map(({ draft }) => draft),
    clearAgent: (agentId: string) => serialize(async () => {
      for (const entries of [pending, discarded]) {
        for (const [id, entry] of entries) {
          if (entry.agentId === agentId) entries.delete(id);
        }
      }
    }),
    propose: (botId: string, agentId: string, input: ReviewInput) => serialize(async () => {
      const replaced = input.replace ? get(botId, agentId, input.replace).input : undefined;
      if (replaced && (replaced.kind !== input.kind ||
        ("target" in replaced && "target" in input && replaced.target !== input.target) ||
        ("targetId" in replaced && "targetId" in input && replaced.targetId !== input.targetId) ||
        ("skill" in replaced && "skill" in input && input.kind === "skill.edit" && replaced.skill.id !== input.skill.id))) {
        throw new Error("REVIEW_NOT_FOUND");
      }
      const draft = await prepare(botId, agentId, input);
      if (input.replace) pending.delete(input.replace);
      return draft;
    }),
    resolve: (botId: string, agentId: string, id: string, op: "confirm" | "discard") => serialize(async () => {
      const { input, draft, managed } = get(botId, agentId, id);
      if (op === "confirm") {
        if (managed && "prepare" in input) {
          const current = await input.prepare();
          if (current.revision !== managed.revision || JSON.stringify(current.preview) !== JSON.stringify(managed.preview)) {
            const replacement = await prepare(botId, agentId, input, current);
            pending.delete(id);
            return { draft, replacement };
          }
          await current.apply();
        }
        try {
          if (draft.kind === "bot.create") await store.create(draft.after);
          else if (draft.kind === "bot.edit" && input.kind === "bot.edit") {
            const current = profileOf(await store.get(input.targetId));
            if (JSON.stringify(current) !== JSON.stringify(draft.before)) throw new Error("REVIEW_CONFLICT");
            await store.update(input.targetId, input.profile);
          } else if ("skill" in input && "skill" in draft) {
            await createSkills(store.workspace(botId), root)
              .commitWrite(input.skill, "bot", draft.kind === "skill.create", draft.kind === "skill.edit" ? draft.before : undefined);
          }
        } catch (error) {
          if (!(error instanceof Error) || error.message !== "REVIEW_CONFLICT") throw error;
          let replacement: ReviewDraft;
          try {
            replacement = await prepare(botId, agentId, input);
          } catch (refreshError) {
            if (!(refreshError instanceof Error) || refreshError.message !== "REVIEW_NO_CHANGES") throw refreshError;
            pending.delete(id);
            return { draft };
          }
          pending.delete(id);
          return { draft, replacement };
        }
      }
      if (op === "discard" && draft.kind !== "bot.create" && draft.kind !== "bot.edit") {
        discarded.set(id, { botId, agentId, draft });
      }
      pending.delete(id);
      return { draft, targetId: input.kind === "bot.edit" ? input.targetId : undefined };
    }),
  };
}
