import type { PluginTimelineTransformerContribution } from "@getpaseo/plugin/client";
import { z } from "zod";
import { MAIL_CARD_KIND, address } from "../shared/mail.ts";

const connectionToolDetail = z.object({
  input: z.object({ action: z.literal("connect") }),
  output: z.object({ structuredContent: z.object({
    status: z.literal("awaiting_confirmation"), draftId: z.uuid(), address: address.optional(),
  }) }),
});

export const mailConnectionTimeline: PluginTimelineTransformerContribution<"tool_call"> = {
  id: "mail-connection-card",
  query: { itemType: "tool_call" },
  transform({ item, phase }) {
    if (phase !== "complete" || item.status !== "completed" ||
        (item.name !== "paseo.mailbox_manage" && item.name !== "mailbox_manage")) return;
    const parsed = connectionToolDetail.safeParse(item.detail);
    if (!parsed.success) return;
    const { draftId, address } = parsed.data.output.structuredContent;
    return { items: [{ type: "plugin", kind: MAIL_CARD_KIND, version: 1,
      data: { kind: "connect", id: draftId, ...(address ? { address } : {}) } }] };
  },
};
