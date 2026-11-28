import { useMemo, type ReactNode } from "react";
import { Platform, Text, View } from "react-native";
import { useTranslation } from "@getpaseo/plugin/client";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import type { Profile, ReviewDraft } from "../shared/bots";
import { skillDiff } from "./review-content";
import { messages } from "./strings";
import { ActionBar, Button, ModalLoading, ModalText, Portrait, Status, row, useUiMetrics, type Theme } from "./ui";

type TextFor = ReturnType<typeof useTranslation<typeof messages.resources.en>>["t"];
const titles = {
  "bot.create": "reviewCreateBot", "bot.edit": "reviewEditBot",
  "skill.create": "reviewCreateSkill", "skill.edit": "reviewEditSkill",
} as const;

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
  const { fontSize } = useUiMetrics();
  const diff = useMemo(() => draft.kind === "skill.edit" ? skillDiff(draft.before, draft.after) : null, [draft]);
  const code = {
    fontFamily: Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" }),
    fontSize, lineHeight: Math.ceil(fontSize * 1.5),
  };
  return <>
    <View style={{ gap: 4 }}>
      <ModalText theme={theme} strong size="title">{draft.skill}</ModalText>
      <ModalText theme={theme} muted size="caption">{t("reviewOwner", { name: draft.owner })}</ModalText>
    </View>
    <View style={{ borderWidth: 1, borderColor: theme.colors.border, borderRadius: 8, backgroundColor: theme.colors.surface0,
      paddingVertical: 12, paddingHorizontal: 16, gap: 8 }}>
      <ModalText theme={theme} muted size="caption">SKILL.md</ModalText>
      {diff ? diff.map(({ sign, lines }, index) => {
        const added = sign === "+";
        const color = added ? theme.colors.statusSuccess : theme.colors.statusDanger;
        return <Text key={index} selectable accessibilityLabel={t(added ? "reviewAdded" : "reviewRemoved") + "\n" + lines.join("\n")}
          style={{ ...code, color: added ? theme.colors.foreground : theme.colors.foregroundMuted }}>
          {lines.map((line, lineIndex) => <Text key={lineIndex}><Text style={{ color }}>{sign} </Text>{line}{lineIndex < lines.length - 1 ? "\n" : ""}</Text>)}
        </Text>;
      }) : <Text selectable style={{ ...code, color: theme.colors.foreground }}>{draft.after}</Text>}
    </View>
  </>;
}

export function ReviewPanel({ draft, theme, t, error, changed, loading, pending, onClose, onResolve, onRetry }: {
  draft?: ReviewDraft; theme: Theme; t: TextFor; error: string; changed?: boolean; loading: boolean;
  pending: "confirm" | "discard" | null;
  onClose(): void; onResolve(op: "confirm" | "discard"): void; onRetry(): void;
}) {
  const { fontSize, inset } = useUiMetrics();
  const title = draft ? t(titles[draft.kind]) : t("reviewOpen");
  const creating = draft && (draft.kind === "bot.create" || draft.kind === "skill.create");
  return <>
    <View style={{ paddingHorizontal: inset, paddingTop: 20, paddingBottom: 12 }}>
      <Text accessibilityRole="header" style={{ fontSize: Math.max(10, fontSize - 1),
        fontWeight: "500", color: theme.colors.foregroundMuted }}>{title}</Text>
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
    </ScrollView>
    <View style={{ paddingHorizontal: inset, paddingTop: 8, paddingBottom: 16 }}>
      {changed && <ModalText theme={theme} muted>{t("reviewRecheck")}</ModalText>}
      <Status theme={theme} text={error} />
      <ActionBar leading={draft && <Button theme={theme} label={t("reviewDiscard")} quiet
        disabled={pending !== null} busy={pending === "discard"} onPress={() => onResolve("discard")} />}>
        <Button theme={theme} quiet label={t("reviewLater")} disabled={pending !== null} onPress={onClose} />
        {draft ? <Button theme={theme} label={t(creating ? "reviewConfirmCreate" : "reviewConfirmEdit")} primary
          disabled={pending !== null} busy={pending === "confirm"} onPress={() => onResolve("confirm")} />
          : error && <Button theme={theme} label={t("retry")} primary onPress={onRetry} />}
      </ActionBar>
    </View>
  </>;
}
