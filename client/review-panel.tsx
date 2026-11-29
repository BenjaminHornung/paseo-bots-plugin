import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { useTranslation } from "@getpaseo/plugin/client";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import type { Profile, ReviewDraft, SkillManagementReview, TaskChangeReview } from "../shared/bots";
import { SkillTextDiff } from "./skill-text-diff";
import { messages } from "./strings";
import { ActionBar, Button, ModalLoading, ModalText, Portrait, Status, row, useUiMetrics, type Theme } from "./ui";

type TextFor = ReturnType<typeof useTranslation<typeof messages.resources.en>>["t"];
const titles = {
  "bot.create": "reviewCreateBot", "bot.edit": "reviewEditBot",
  "skill.create": "reviewCreateSkill", "skill.edit": "reviewEditSkill",
} as const;

const skillTitles = {
  enable: "reviewEnableSkill", disable: "reviewDisableSkill", restore: "reviewRestoreSkill",
  delete: "reviewDeleteSkill", import: "reviewImportSkill",
} as const;
const taskTitles = {
  create: "reviewCreateTask", edit: "reviewEditTask", pause: "reviewPauseTask",
  resume: "reviewResumeTask", run: "reviewRunTask", delete: "reviewDeleteTask",
} as const;

function reviewLabels(draft: ReviewDraft) {
  if (draft.kind === "skill.manage") return {
    title: skillTitles[draft.action], confirm: draft.action === "delete" ? "remove" : "reviewConfirm",
  } as const;
  if (draft.kind === "task.change") return {
    title: taskTitles[draft.action],
    confirm: ({ create: "reviewConfirmCreate", edit: "reviewConfirmEdit", pause: "pause", resume: "resume", run: "run", delete: "remove" } as const)[draft.action],
  } as const;
  return { title: titles[draft.kind], confirm: draft.kind === "bot.create" || draft.kind === "skill.create" ?
    "reviewConfirmCreate" : "reviewConfirmEdit" } as const;
}

function Field({ theme, label, children }: { theme: Theme; label: string; children: ReactNode }) {
  return <View style={{ gap: 8 }}>
    <ModalText theme={theme} strong size="caption">{label}</ModalText>
    {children}
  </View>;
}

function ProfileIdentity({ theme, profile, showColor }: { theme: Theme; profile: Profile; showColor?: boolean }) {
  return <View style={{ ...row, gap: 12 }}>
    <Portrait bot={profile} size={40} />
    <View style={{ flex: 1, minWidth: 0 }}>
      <ModalText theme={theme} strong size="title">{profile.name}</ModalText>
      {showColor && <ModalText theme={theme} muted size="caption">{profile.color.toUpperCase()}</ModalText>}
    </View>
  </View>;
}

function Comparison({ theme, t, before, after }: { theme: Theme; t: TextFor; before: ReactNode; after: ReactNode }) {
  const column = { flexBasis: 200, flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 4 };
  return <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 20 }}>
    <View style={column}><ModalText theme={theme} muted size="caption">{t("reviewBefore")}</ModalText>{before}</View>
    <View style={column}><ModalText theme={theme} muted size="caption">{t("reviewAfter")}</ModalText>{after}</View>
  </View>;
}

function BotChanges({ draft, theme, t }: { draft: Extract<ReviewDraft, { kind: "bot.edit" }>; theme: Theme; t: TextFor }) {
  const { before, after } = draft;
  const portraitChanged = before.portrait !== after.portrait || before.color !== after.color;
  return <>
    <ProfileIdentity theme={theme} profile={before} />
    {before.name !== after.name && <Field theme={theme} label={t("name")}><Comparison {...{ theme, t }}
      before={<ModalText theme={theme}>{before.name}</ModalText>} after={<ModalText theme={theme}>{after.name}</ModalText>} /></Field>}
    {portraitChanged && <Field theme={theme} label={t("avatar")}><Comparison {...{ theme, t }}
      before={<View style={row}><Portrait bot={before} size={30} /><ModalText theme={theme}>{before.color.toUpperCase()}</ModalText></View>}
      after={<View style={row}><Portrait bot={after} size={30} /><ModalText theme={theme}>{after.color.toUpperCase()}</ModalText></View>} /></Field>}
    {before.role !== after.role && <Field theme={theme} label={t("instructions")}><Comparison {...{ theme, t }}
      before={<ModalText theme={theme}>{before.role || "—"}</ModalText>} after={<ModalText theme={theme}>{after.role || "—"}</ModalText>} /></Field>}
  </>;
}

function SkillContent({ draft, theme, t }: {
  draft: Extract<ReviewDraft, { kind: "skill.create" | "skill.edit" }>; theme: Theme; t: TextFor;
}) {
  return <>
    <View style={{ gap: 4 }}>
      <ModalText theme={theme} strong size="title">{draft.skill}</ModalText>
      <ModalText theme={theme} muted size="caption">{t("reviewOwner", { name: draft.owner })}</ModalText>
    </View>
    <SkillTextDiff theme={theme} before={draft.kind === "skill.edit" ? draft.before : undefined} after={draft.after}
      labels={{ added: t("reviewAdded"), removed: t("reviewRemoved"), gap: t("reviewUnchangedLines") }} />
  </>;
}

function SkillManagement({ draft, theme, t }: { draft: SkillManagementReview; theme: Theme; t: TextFor }) {
  return <>
    <ModalText theme={theme} muted size="caption">{t("reviewOwner", { name: draft.owner })}</ModalText>
    {draft.skills.map((skill) => <Field key={skill.id} theme={theme} label={skill.id}>
      {!!skill.description && <ModalText theme={theme}>{skill.description}</ModalText>}
      {draft.action === "import" ? <>
        {skill.url && <ModalText theme={theme} muted>{skill.url}</ModalText>}
        {skill.revision && <ModalText theme={theme} muted size="caption">{skill.revision}</ModalText>}
        <ModalText theme={theme}>{skill.body}</ModalText>
      </> : <ModalText theme={theme} muted>{t(skill.enabled ? "enabled" : "disabled")}</ModalText>}
      {draft.restoredContent && <Comparison {...{ theme, t }}
        before={<ModalText theme={theme}>{skill.body}</ModalText>}
        after={<ModalText theme={theme}>{draft.restoredContent}</ModalText>} />}
    </Field>)}
  </>;
}

function TaskChangeContent({ draft, theme, t }: { draft: TaskChangeReview; theme: Theme; t: TextFor }) {
  const { action, before, after } = draft;
  type Snapshot = NonNullable<TaskChangeReview["after"]>;
  function fields(task: Snapshot) {
    const status = { active: t("active"), paused: t("paused"), completed: t("finished") } as Record<string, string>;
    return [
      { label: "reviewScheduleName", value: task.name ?? t("reviewUnnamedSchedule") },
      { label: "taskPrompt", value: task.prompt },
      { label: "reviewCadence", value: task.everyMs === undefined ? task.cron || "—" :
        t("reviewInterval", { seconds: task.everyMs / 1000 }) },
      { label: "reviewTimezone", value: task.timezone },
      { label: "scheduleAgent", value: task.agent ? [task.agent.provider, task.agent.model ?? t("agentDefault"),
        task.agent.thinkingOptionId].filter(Boolean).join(" / ") : t("reviewCurrentAgent") },
      { label: "reviewPermissionMode", value: task.agent?.modeId ?? t("agentDefault") },
      { label: "reviewScheduleStatus", value: status[task.status] ?? task.status },
    ] as const;
  }
  const shown = after ?? before;
  if (!shown) return null;
  const prior = before && fields(before);
  return <>
    {fields(shown).map(({ label, value }, index) => {
      const from = prior?.[index].value;
      const text = <ModalText theme={theme}>{value}</ModalText>;
      return <Field key={label} theme={theme} label={t(label)}>
        {from !== undefined && from !== value ? <Comparison {...{ theme, t }}
          before={<ModalText theme={theme}>{from}</ModalText>} after={text} /> : text}
      </Field>;
    })}
    {(action === "create" || action === "edit" || action === "resume" || action === "run") &&
      <ModalText theme={theme} muted size="caption">{t(shown.agent ? "scheduleUnattended" : "reviewChatPermissions")}</ModalText>}
  </>;
}

export function ReviewPanel({ draft, theme, t, error, changed, loading, pending, onClose, onResolve, onRetry }: {
  draft?: ReviewDraft; theme: Theme; t: TextFor; error: string; changed?: boolean; loading: boolean;
  pending: "confirm" | "discard" | null;
  onClose(): void; onResolve(op: "confirm" | "discard"): void; onRetry(): void;
}) {
  const { fontFamily, fontSize, inset } = useUiMetrics();
  const labels = draft && reviewLabels(draft);
  return <>
    <View style={{ paddingHorizontal: inset, paddingTop: 20, paddingBottom: 12 }}>
      <Text accessibilityRole="header" style={{ fontFamily, fontSize: Math.max(10, fontSize - 1),
        fontWeight: "500", color: theme.colors.foregroundMuted }}>{t(labels?.title ?? "reviewOpen")}</Text>
    </View>
    <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingHorizontal: inset, paddingBottom: 4, gap: 20 }}>
      {loading && <ModalLoading theme={theme} label={t("loading")} />}
      {draft?.kind === "bot.create" && <>
        <ProfileIdentity theme={theme} profile={draft.after} showColor />
        {draft.after.role && <Field theme={theme} label={t("instructions")}>
          <ModalText theme={theme}>{draft.after.role}</ModalText>
        </Field>}
      </>}
      {draft?.kind === "bot.edit" && <BotChanges {...{ draft, theme, t }} />}
      {draft && "skill" in draft && <SkillContent {...{ draft, theme, t }} />}
      {draft?.kind === "skill.manage" && <SkillManagement {...{ draft, theme, t }} />}
      {draft?.kind === "task.change" && <TaskChangeContent {...{ draft, theme, t }} />}
    </ScrollView>
    <View style={{ paddingHorizontal: inset, paddingTop: 8, paddingBottom: 16 }}>
      {changed && <ModalText theme={theme} muted>{t("reviewRecheck")}</ModalText>}
      <Status theme={theme} text={error} />
      <ActionBar leading={draft && <Button theme={theme} label={t("reviewDiscard")} outline
        disabled={pending !== null} busy={pending === "discard"} onPress={() => onResolve("discard")} />}>
        <Button theme={theme} outline label={t("reviewLater")} disabled={pending !== null} onPress={onClose} />
        {labels ? <Button theme={theme} label={t(labels.confirm)} primary danger={labels.confirm === "remove"}
          disabled={pending !== null} busy={pending === "confirm"} onPress={() => onResolve("confirm")} />
          : error && <Button theme={theme} label={t("retry")} primary onPress={onRetry} />}
      </ActionBar>
    </View>
  </>;
}
