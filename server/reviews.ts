import { randomUUID } from "node:crypto";
import type { Profile, ReviewDraft } from "../shared/bots";
import { createSerialQueue } from "./serial-queue.ts";
import { createSkills } from "./skills.ts";
import { newProfile, type createStore } from "./store.ts";

type SkillInput = { id: string; description: string; body: string };
export type ReviewInput = { replace?: string } & (
  | { kind: "bot.create"; profile: Pick<Profile, "name"> & Partial<Profile> }
  | { kind: "bot.edit"; targetId: string; profile: Partial<Profile> }
  | { kind: "skill.create" | "skill.edit"; skill: SkillInput }
);

function profileOf({ name, role, portrait, color }: Profile): Profile {
  return { name, role, portrait, color };
}

export function reviewName(draft: ReviewDraft) {
  return "skill" in draft ? draft.skill : draft.after.name;
}

export function createReviews(store: ReturnType<typeof createStore>, root: string) {
  const pending = new Map<string, { botId: string; agentId: string; input: ReviewInput; draft: ReviewDraft }>();
  const serialize = createSerialQueue();

  function get(botId: string, agentId: string, id: string) {
    const entry = pending.get(id);
    if (!entry || entry.botId !== botId || entry.agentId !== agentId) throw new Error("REVIEW_NOT_FOUND");
    return entry;
  }

  async function prepare(botId: string, agentId: string, input: ReviewInput): Promise<ReviewDraft> {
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
    }
    pending.set(id, { botId, agentId, input, draft });
    return draft;
  }

  return {
    list: (botId: string, agentId: string) => Array.from(pending.values())
      .filter((entry) => entry.botId === botId && entry.agentId === agentId)
      .map(({ draft }) => draft),
    clearAgent: (agentId: string) => serialize(async () => {
      for (const [id, entry] of pending) {
        if (entry.agentId === agentId) pending.delete(id);
      }
    }),
    propose: (botId: string, agentId: string, input: ReviewInput) => serialize(async () => {
      const replaced = input.replace ? get(botId, agentId, input.replace).input : undefined;
      if (replaced && (replaced.kind !== input.kind ||
        ("targetId" in replaced && "targetId" in input && replaced.targetId !== input.targetId) ||
        ("skill" in replaced && "skill" in input && input.kind === "skill.edit" && replaced.skill.id !== input.skill.id))) {
        throw new Error("REVIEW_NOT_FOUND");
      }
      const draft = await prepare(botId, agentId, input);
      if (input.replace) pending.delete(input.replace);
      return draft;
    }),
    resolve: (botId: string, agentId: string, id: string, op: "confirm" | "discard") => serialize(async () => {
      const { input, draft } = get(botId, agentId, id);
      if (op === "confirm") {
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
      pending.delete(id);
      return { draft, targetId: input.kind === "bot.edit" ? input.targetId : undefined };
    }),
  };
}
