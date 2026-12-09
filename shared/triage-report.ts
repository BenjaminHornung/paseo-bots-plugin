import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";


const reportName = /(reports)[\\/]([0-9]{4}-[0-9]{2}-[0-9]{2})[\\/]([a-z0-9][a-z0-9._-]{0,100}\.md)/i;
const receiptLine = new RegExp(
  "^\\s*(?:Bericht|Report):\\s*[^\\r\\n]*?" + reportName.source +
  "[^\\r\\n]*?\\bAgent(?:-ID)?:\\s*[^a-f0-9]*([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})[^\\r\\n]*$",
  "gim",
);

export const triageReport = defineRpc({
  name: "triage-report",
  input: z.object({ day: z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/),
    file: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,100}\.md$/i), agentId: z.uuid() }),
  output: z.object({ path: z.string(), text: z.string(), title: z.string() }).nullable(),
});

export function triageReportLinks(text: string) {
  const links = [...text.matchAll(receiptLine)].map(([, , day, file, agentId]) => ({
    day, file, agentId, label: file.replace(/\.md$/i, "").replace(/^ado-pr-(\d+)(?:-.*)?$/i, "PR $1")
      .replace(/^mail-(?:mail-)?/i, "").replace(/-[a-f0-9]{24}$/i, "").replace(/^(?!PR )([a-z0-9-]+)$/i, (_, key) => key.replaceAll("-", " ")),
  }));
  return { text: text.replace(receiptLine, ""), links };
}