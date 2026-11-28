import { useMemo, useState } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { Icon, SettingsCard, SettingsSelect, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { Pressable, View } from "react-native";
import { skillId, type Memory, type Skill, type Task } from "../shared/bots";
import type { AssistantData, AssistantResult } from "./data";
import { useScheduleAgent } from "./schedule-agent";
import { parseTiming, repeatOptions, toCron, type Repeat, type ScheduleTiming } from "./schedule-timing";
import { ActionBar, Button, ConfirmDelete, Field, ModalLoading, ModalState, ModalText, Muted, Status, row, wrapRow, useUiMetrics, type Theme } from "./ui";

type Props = { theme: Theme; id: string; data: AssistantData };
type Tab = "memory" | "skills" | "tasks";
type Entry = Memory | Skill | Task;

const monthDates = Array.from({ length: 31 }, (_, index) => String(index + 1));

function weekdayNames(locale: string) {
  const formatter = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  return Array.from({ length: 7 }, (_, day) => formatter.format(Date.UTC(2024, 0, 7 + day)));
}

function displayDate(value: string, locale: string, timeZone?: string) {
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone }).format(new Date(value));
  } catch {
    return value;
  }
}

export function Collection({ theme, id, data, locale, tab, details }: Props & {
  tab: Tab; locale: string; details: UseQueryResult<AssistantResult>;
}) {
  const [editing, setEditing] = useState<Entry | "new" | "import" | null>(null);
  const [note, setNote] = useState("");
  const { t, label } = data;
  const days = useMemo(() => tab === "tasks" ? weekdayNames(locale) : [], [locale, tab]);
  const collection = useQuery({
    queryKey: ["assistants", id, tab],
    queryFn: tab === "memory" ? undefined : () => data.call({ op: tab, id, change: { action: "list" } }),
    enabled: tab !== "memory",
    refetchInterval: tab === "tasks" ? 8_000 : false, retry: false,
  });
  const query = tab === "memory" ? details : collection;
  const finish = () => { setEditing(null); data.setError(""); };
  const entries = (query.data?.memories ?? query.data?.skills ?? query.data?.tasks ?? []) as Entry[];
  function edit(value: Entry | "new" | "import") {
    data.setError("");
    setNote("");
    setEditing(value);
  }
  if (editing === "import") return <ImportSkills {...{ theme, id, data }} onClose={finish} />;
  if (editing) {
    if (tab === "memory") return <MemoryEditor {...{ theme, id, data }} item={editing === "new" ? undefined : editing as Memory} onClose={finish} />;
    if (tab === "skills") return <SkillEditor {...{ theme, id, data }} item={editing === "new" ? undefined : editing as Skill} onClose={finish} />;
    return <TaskEditor {...{ theme, id, data, days }} item={editing === "new" ? undefined : editing as Task}
      onClose={finish} onRun={() => { finish(); setNote(t("sent")); }} />;
  }

  function describe(item: Entry) {
    if ("updated" in item) return { title: item.text, body: "",
      meta: [t(item.source === "bot" ? "memoryBot" : "memoryUser"), displayDate(item.updated, locale)].join(" · ") };
    if ("enabled" in item) return { title: item.id, body: item.description, meta: [
      item.source === "bot" ? t("botSource") : item.source === "user" ? t("userSource")
        : item.source === "local" ? t("localSource") : item.source, item.enabled ? t("enabled") : t("disabled")].filter(Boolean).join(" · ") };
    const timing = parseTiming(item.cron);
    const cadence = timing.repeat === "customCron" ? timing.expression : [
      t(timing.repeat),
      timing.repeat === "repeatWeekly" ? timing.days.map((day) => days[day]).join(", ")
        : timing.repeat === "repeatMonthly" ? timing.days.join(", ") : "",
      timing.time,
    ].filter(Boolean).join(" · ");
    const status = item.status === "active" || item.status === "paused" || item.status === "completed"
      ? t(item.status === "completed" ? "finished" : item.status) : item.status;
    return { title: item.name || item.prompt, body: cadence, meta: [status,
      item.nextRunAt && displayDate(item.nextRunAt, locale, item.timezone)].filter(Boolean).join(" · ") };
  }

  const actions = <>
    {tab === "skills" && <Button theme={theme} quiet label={t("import")} onPress={() => edit("import")} />}
    <Button theme={theme} label={t("create")} icon="Plus" primary onPress={() => edit("new")} />
  </>;
  if (query.isPending) return <ModalLoading theme={theme} label={t("loading")} />;
  if (query.isError && !query.data) return <ModalState theme={theme} text={label(query.error)} icon="CircleAlert" error>
    <Button theme={theme} label={t("retry")} onPress={() => void query.refetch()} />
  </ModalState>;

  return <View style={{ gap: 16 }}>
    {query.isError ? <View style={wrapRow}>
      <View style={{ flex: 1 }}><Status theme={theme} text={label(query.error)} /></View>
      <Button theme={theme} label={t("retry")} onPress={() => void query.refetch()} />
    </View> : <Status theme={theme} text={data.error} />}
    {note && <Muted theme={theme}>{note}</Muted>}
    {entries.length ? <>
      <View style={{ ...wrapRow, justifyContent: "flex-end" }}>{actions}</View>
      <View>
        {entries.map((item, index) => {
          const { title, body, meta } = describe(item);
          return <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={t("edit") + " · " + title}
            onPress={() => edit(item)} style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
              ...row, gap: 16, paddingVertical: 12, paddingHorizontal: 8,
              borderTopWidth: index > 0 ? 1 : 0, borderTopColor: theme.colors.border,
              backgroundColor: hovered || pressed ? theme.colors.surface1 : "transparent",
            })}>
            <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
              <ModalText theme={theme} strong={!("updated" in item)}>{title}</ModalText>
              {body !== "" && <ModalText theme={theme} muted>{body}</ModalText>}
              <Muted theme={theme}>{meta}</Muted>
            </View>
            <Icon name="Pencil" size={14} color={theme.colors.foregroundMuted} />
          </Pressable>;
        })}
      </View>
    </> : <ModalState theme={theme} text={t(tab === "memory" ? "emptyMemory" : tab === "skills" ? "emptySkills" : "emptyTasks")}
      icon={tab === "memory" ? "NotebookPen" : tab === "skills" ? "Layers" : "CalendarClock"}>
      {actions}
    </ModalState>}
  </View>;
}

function EditorActions({ theme, data, onClose, save, remove, children }: Pick<Props, "theme" | "data"> & {
  onClose(): void; save?: () => void; remove?: () => void; children?: React.ReactNode;
}) {
  const { t, pending, pendingInput, error } = data;
  const saving = pendingInput?.op === "memory" ||
    (pendingInput?.op === "skills" && (pendingInput.change.action === "create" || pendingInput.change.action === "edit")) ||
    (pendingInput?.op === "tasks" && pendingInput.change.action === "save");
  return <>
    <Status theme={theme} text={error} />
    <ActionBar leading={remove && <Button theme={theme} label={t("remove")}
      icon="Trash2" iconOnly danger disabled={pending} onPress={remove} />}>
      <Button theme={theme} quiet label={t("cancel")} disabled={pending} onPress={onClose} />
      {children}
      {save && <Button theme={theme} primary label={t("save")} disabled={pending} busy={saving} onPress={save} />}
    </ActionBar>
  </>;
}

function MemoryEditor({ theme, id, data, item, onClose }: Props & { item?: Memory; onClose(): void }) {
  const [text, setText] = useState(item?.text ?? "");
  const [deleting, setDeleting] = useState(false);
  const { t, change } = data;
  async function commit(remove = false) {
    if (!remove && !text.trim()) return data.setError(t("incomplete"));
    if (await change({ op: "memory", id, change: { id: item?.id, revision: item?.revision, text: remove ? undefined : text } })) onClose();
  }
  if (deleting) return <ConfirmDelete {...{ theme, data }} onCancel={() => setDeleting(false)} onDelete={() => void commit(true)} />;
  return <View style={{ gap: 16 }}>
    <Field {...{ theme }} label={t("memoryText")} placeholder={t("memoryPlaceholder")} value={text} onChangeText={setText} multiline maxLength={32_000} />
    <EditorActions {...{ theme, data, onClose }} save={() => void commit()}
      remove={item ? () => setDeleting(true) : undefined} />
  </View>;
}

function SkillEditor({ theme, id, data, item, onClose }: Props & { item?: Skill; onClose(): void }) {
  const [name, setName] = useState(item?.id ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [body, setBody] = useState(item?.body ?? "");
  const [deleting, setDeleting] = useState(false);
  const { t, change, pending } = data;
  const [enabled, setEnabled] = useState(item?.enabled ?? true);
  async function commit(remove = false) {
    if (remove && !item) return;
    if (!remove && !skillId.safeParse(name).success) return data.setError(t("invalidSkill"));
    if (!remove && (!description.trim() || !body.trim())) return data.setError(t("incomplete"));
    if (await change({ op: "skills", id, change: remove && item ? { action: "delete", id: item.id }
      : { action: item ? "edit" : "create", id: name, description, body } })) onClose();
  }
  if (deleting) return <ConfirmDelete {...{ theme, data }} onCancel={() => setDeleting(false)} onDelete={() => void commit(true)} />;
  return <View style={{ gap: 16 }}>
    {item ? <ModalText {...{ theme }} size="title" strong>{item.id}</ModalText>
      : <Field {...{ theme }} label={t("skillName")} placeholder={t("skillNamePlaceholder")} value={name} onChangeText={setName} code maxLength={64} />}
    <Field {...{ theme }} label={t("skillDescription")} placeholder={t("skillDescriptionPlaceholder")} value={description} onChangeText={setDescription} maxLength={1024} />
    <Field {...{ theme }} label={t("skillBody")} placeholder={t("skillBodyPlaceholder")} value={body} onChangeText={setBody} multiline maxLength={32_000} />
    {item && <SettingsCard><SettingsSwitch label={t("enabled")} value={enabled} disabled={pending}
      onValueChange={(value) => void change({ op: "skills", id, change: { action: "toggle", id: item.id, enabled: value } })
        .then((result) => { if (result) setEnabled(value); })} /></SettingsCard>}
    {item?.canRestore && <View style={wrapRow}><Button {...{ theme }} quiet label={t("restore")} disabled={pending}
      onPress={() => void change({ op: "skills", id, change: { action: "restore", id: item.id } }).then((result) => { if (result) onClose(); })} /></View>}
    <EditorActions {...{ theme, data, onClose }} save={() => void commit()}
      remove={item ? () => setDeleting(true) : undefined} />
  </View>;
}

function ImportSkills({ theme, id, data, onClose }: Props & { onClose(): void }) {
  const [source, setSource] = useState("");
  const [preview, setPreview] = useState<Skill[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const { t, change, pending } = data;
  async function inspect() {
    if (!source.trim()) return data.setError(t("incomplete"));
    const result = await change({ op: "skills", id, change: { action: "preview", source } });
    if (result?.skills) {
      setPreview(result.skills);
      setSelected(result.skills.map((item) => item.id));
    }
  }
  return <View style={{ gap: 16 }}>
    {preview ? <SettingsCard>
      {preview.map((item, index) => <SettingsSwitch key={item.id + index} label={item.id} hint={[item.description, item.revision?.slice(0, 8)].filter(Boolean).join(" · ")}
        value={selected.includes(item.id)} onValueChange={(on) => setSelected((list) => on ? [...list, item.id] : list.filter((key) => key !== item.id))} />)}
    </SettingsCard> : <Field {...{ theme }} label={t("importSource")} placeholder={t("importSourcePlaceholder")} value={source} onChangeText={setSource} code maxLength={2048} />}
    <EditorActions {...{ theme, data }} onClose={onClose}>
      <Button {...{ theme }} label={t(preview ? "import" : "preview")} primary busy={pending}
        disabled={Boolean(preview && !selected.length)} onPress={() => {
          if (!preview) return void inspect();
          void change({ op: "skills", id, change: { action: "import", source, selected, revision: preview?.[0]?.revision } }).then((result) => { if (result) onClose(); });
        }} />
    </EditorActions>
  </View>;
}

function TaskEditor({ theme, id, data, item, days, onClose, onRun }: Props & { item?: Task; days: string[]; onClose(): void; onRun(): void }) {
  const initial = parseTiming(item?.cron ?? "0 9 * * 1");
  const [prompt, setPrompt] = useState(item?.prompt ?? "");
  const [name, setName] = useState(item?.name ?? "");
  const [repeat, setRepeat] = useState<Repeat>(initial.repeat);
  const [expression, setExpression] = useState(initial.repeat === "customCron" ? initial.expression : "");
  const [time, setTime] = useState(initial.repeat === "customCron" ? "09:00" : initial.time);
  const [weekdays, setWeekdays] = useState(initial.repeat === "repeatWeekly" ? initial.days : [1]);
  const [dates, setDates] = useState(initial.repeat === "repeatMonthly" ? initial.days : [1]);
  const [deleting, setDeleting] = useState(false);
  const legacy = Boolean(item && !item.agent);
  const [independent, setIndependent] = useState(!legacy);
  const { configuration, fields: agentFields } = useScheduleAgent(item?.agent, independent, data, theme);
  const { t, change, pending } = data;
  const { target } = useUiMetrics();
  const timezone = item?.timezone ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  const monthly = repeat === "repeatMonthly";
  const showDays = monthly || repeat === "repeatWeekly";
  const selectedDays = monthly ? dates : weekdays;
  const setSelectedDays = monthly ? setDates : setWeekdays;
  const timing: ScheduleTiming = repeat === "customCron" ? { repeat, expression }
    : repeat === "repeatWeekly" || repeat === "repeatMonthly" ? { repeat, time, days: selectedDays }
    : { repeat, time };
  const cron = toCron(timing);

  async function save() {
    if (!prompt.trim()) return data.setError(t("incomplete"));
    if (independent && !configuration) return data.setError(t("scheduleAgentUnavailable"));
    if (!cron) return data.setError(t(repeat === "customCron" ? "invalidCron"
      : showDays && !selectedDays.length ? "selectScheduleDay" : "invalidTime"));
    const result = await change({ op: "tasks", id, change: { action: "save", id: item?.id, name: name.trim() || undefined,
      prompt, cron, timezone, agent: configuration } });
    if (result) onClose();
  }
  async function action(action: "delete" | "pause" | "resume" | "run") {
    if (!item) return;
    if (!await change({ op: "tasks", id, change: { action, id: item.id } })) return;
    if (action === "run") onRun();
    else onClose();
  }
  if (deleting) return <ConfirmDelete {...{ theme, data }} onCancel={() => setDeleting(false)} onDelete={() => void action("delete")} />;
  return <View style={{ gap: 24 }}>
    <View style={{ gap: 16 }}>
      <Field {...{ theme }} label={t("taskPrompt")} placeholder={t("taskPromptPlaceholder")} value={prompt} onChangeText={setPrompt} multiline maxLength={32_000} />
      <Field {...{ theme }} label={t("taskName")} placeholder={t("taskNamePlaceholder")} value={name} onChangeText={setName} maxLength={80} />
    </View>
    <View style={{ gap: 16 }}>
      <SettingsCard>
        <SettingsSelect label={t("repeat")} value={repeat} disabled={pending}
          options={repeatOptions.map((value) => ({ value, label: t(value) }))}
          onValueChange={(value) => {
            if (value === "customCron" && !expression) setExpression(cron ?? "");
            data.setError("");
            setRepeat(value);
          }} />
      </SettingsCard>
      {showDays && <View style={{ gap: 8 }}>
        <ModalText theme={theme} strong size="caption">{t(monthly ? "monthDates" : "weekday")}</ModalText>
        <View style={{ ...wrapRow, gap: 4 }}>{(monthly ? monthDates : days).map((label, index) => {
          const day = monthly ? index + 1 : index;
          const selected = selectedDays.includes(day);
          return <Pressable key={day} accessibilityRole="checkbox" aria-checked={selected} disabled={pending}
            onPress={() => {
              data.setError("");
              setSelectedDays((list) => list.includes(day) ? list.filter((value) => value !== day) : [...list, day]);
            }}
            style={{ minHeight: target, minWidth: target, flexGrow: monthly ? 0 : 1, paddingHorizontal: 6, borderRadius: 8,
              alignItems: "center", justifyContent: "center", borderWidth: 1,
              borderColor: selected ? theme.colors.foregroundMuted : theme.colors.border,
              backgroundColor: selected ? theme.colors.surface2 : "transparent" }}>
            <ModalText theme={theme} strong={selected}>{label}</ModalText>
          </Pressable>;
        })}</View>
        {monthly && dates.some((date) => date > 28) && <Muted theme={theme}>{t("missingMonthDates")}</Muted>}
      </View>}
      {repeat === "customCron"
        ? <Field {...{ theme }} label={t("cadence")} placeholder="0 9 * * 1-5" value={expression} onChangeText={setExpression} code maxLength={100} />
        : <Field {...{ theme }} label={t("time")} placeholder="09:00" value={time} onChangeText={setTime} code maxLength={5} />}
      <Muted {...{ theme }}>{timezone}</Muted>
    </View>
    {legacy && <SettingsCard>
      <SettingsSwitch label={t("scheduleIndependent")} hint={t("scheduleConvertHint")}
        value={independent} onValueChange={setIndependent} disabled={pending || item?.status === "completed"} />
    </SettingsCard>}
    {agentFields}
    {item && item.status !== "completed" && <View style={wrapRow}>
      <Button {...{ theme }} quiet label={t(item.status === "paused" ? "resume" : "pause")} disabled={pending}
        onPress={() => void action(item.status === "paused" ? "resume" : "pause")} />
      <Button {...{ theme }} quiet label={t("run")} disabled={pending} onPress={() => void action("run")} />
    </View>}
    <EditorActions {...{ theme, data, onClose }} save={() => void save()}
      remove={item ? () => setDeleting(true) : undefined} />
  </View>;
}
