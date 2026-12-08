import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const globalContextLimit = 4000;
export const globalContextValue = z.string().trim().max(globalContextLimit);

// Read settings saved before the General page used a single save.
export const globalContextSettings = defineSettings({
  id: "global-context",
  scope: "host",
  version: 1,
  schema: z.object({ instructions: globalContextValue.default("") }),
});
