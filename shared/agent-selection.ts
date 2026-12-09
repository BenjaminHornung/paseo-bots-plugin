import { z } from "zod";

const choice = z.string().trim().min(1).max(160);
export const agentProfileRef = z.strictObject({ profileId: choice });
const manualAgent = z.strictObject({
  provider: choice, model: choice, modeId: choice.optional(), thinkingOptionId: choice.optional(),
});
export const eventAgent = z.union([agentProfileRef, manualAgent]);
