import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { SettingsCard, SettingsRow, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import type { Memory, Skill, Task } from "../shared/bots";
import type { AssistantData } from "./data";
import { Button, Field, Muted, Status, wrapRow, type Theme } from "./ui";

type Props = { theme: Theme; id: string; data: AssistantData; locale: string };
type Tab = "memory" | "skills" | "tasks";
type Entry = Memory | Skill | Task;

const dayNames = (locale: string) => Array.from({ length: 7 }, (_, day) =>
  new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 7 + day))));
function displayDate(value: string, locale: string, timeZone?: string) {
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone }).format(new Date(value));
  } catch {
    return value;
  }
}

export function Collection({ theme, id, data, locale, tab }: Props & { tab: Tab }) {
  const [editing, setEditing] = useState<Entry | "new" | "import" | null>(null);
  const [note, setNote] = useState("");
  const { t, label } = data;
  const query = useQuery({
    queryKey: ["assistants", id, tab],
    queryFn: () => tab === "memory" ? data.call({ op: "get", id })
      : data.call({ op: tab, id, change: { action: "list" } }),
    refetchInterval: tab === "tasks" ? 8_000 : false, retry: false,
  });
  const finish = () => { setEditing(null); data.setError(""); };
  const entries = (query.data?.memories ?? query.data?.skills ?? query.data?.tasks ?? []) as Entry[];
  function edit(value: Entry | "new" | "import") {
    data.setError("");
    setNote("");
    setEditing(value);
  }
  if (editing === "import") return <ImportSkills {...{ theme, id, data, locale }} onClose={finish} />;
  if (editing) {
    if (tab === "memory") return <MemoryEditor {...{ theme, id, data, locale }} item={editing === "new" ? undefined : editing as Memory} onClose={finish} />;
    if (tab === "skills") return <SkillEditor {...{ theme, id, data, locale }} item={editing === "new" ? undefined : editing as Skill} onClose={finish} />;
    return <TaskEditor {...{ theme, id, data, locale }} item={editing === "new" ? undefined : editing as Task}
      onClose={finish} onRun={() => { finish(); setNote(t("sent")); }} />;
  }

  function describe(item: Entry) {
    if ("updated" in item) return { title: item.text,
      hint: [t(item.source === "bot" ? "memoryBot" : "memoryUser"), displayDate(item.updated, locale)].join(" · ") };
    if ("enabled" in item) return { title: item.id, hint: [item.description,
      item.source === "bot" ? t("botSource") : item.source === "user" ? t("userSource")
        : item.source === "local" ? t("localSource") : item.source, item.enabled ? t("enabled") : t("disabled")].filter(Boolean).join(" · ") };
    const weekly = /^(\d{1,2}) (\d{1,2}) \* \* ([0-6])$/.exec(item.cron);
    const time = weekly ? dayNames(locale)[Number(weekly[3])] + " " + weekly[2].padStart(2, "0") + ":" + weekly[1].padStart(2, "0") : item.cron;
    const status = item.status === "active" || item.status === "paused" || item.status === "completed"
      ? t(item.status === "completed" ? "finished" : item.status) : item.status;
    return { title: item.name || item.prompt, hint: [time, status,
      item.nextRunAt && displayDate(item.nextRunAt, locale, item.timezone)].filter(Boolean).join(" · ") };
  }

  return (
    <View style={{ gap: 12 }}>
      <View style={{ ...wrapRow, justifyContent: "flex-end" }}>
        {tab === "skills" && <Button {...{ theme }} label={t("import")} icon="Download" onPress={() => edit("import")} />}
        <Button {...{ theme }} primary label={t("create")} icon="Plus" onPress={() => edit("new")} />
      </View>
      <Status {...{ theme }} text={query.isError ? label(query.error) : data.error} />
      {query.isError && <Button {...{ theme }} label={t("retry")} onPress={() => void query.refetch()} />}
      {note && <Muted {...{ theme }}>{note}</Muted>}
      {query.isPending ? <Muted {...{ theme }}>{t("loading")}</Muted> : entries.length ? <SettingsCard>
        {entries.map((item) => {
          const { title, hint } = describe(item);
          return <SettingsRow key={item.id} label={title} hint={hint}>
            <Button {...{ theme }} label={t("edit")} icon="Pencil" iconOnly onPress={() => edit(item)} />
          </SettingsRow>;
        })}
      </SettingsCard> : !query.isError && <Muted {...{ theme }}>{t(tab === "memory" ? "emptyMemory" : tab === "skills" ? "emptySkills" : "emptyTasks")}</Muted>}

    </View>
  );
}

function EditorActions({ theme, data, onClose, save, remove, children }: Pick<Props, "theme" | "data"> & {
  onClose(): void; save?: () => void; remove?: () => void; children?: React.ReactNode;
}) {
  const { t, pending, error } = data;
  return <>
    <Status {...{ theme }} text={error} />
    <View style={{ ...wrapRow, justifyContent: "flex-end" }}>
      {remove && <Button {...{ theme }} label={t("remove")} danger disabled={pending} onPress={remove} />}
      {children}
      <Button {...{ theme }} label={t("cancel")} disabled={pending} onPress={onClose} />
      {save && <Button {...{ theme }} primary label={t("save")} disabled={pending} onPress={save} />}
    </View>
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
  return <View style={{ gap: 12 }}>
    <Field {...{ theme }} label={t("memoryText")} value={text} onChangeText={setText} multiline maxLength={32_000} />
    {deleting && <Muted {...{ theme }}>{t("removeItem")}</Muted>}
    <EditorActions {...{ theme, data }} onClose={deleting ? () => setDeleting(false) : onClose}
      save={deleting ? undefined : () => void commit()}
      remove={item ? () => deleting ? void commit(true) : setDeleting(true) : undefined} />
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
    if (!remove && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) return data.setError(t("invalidSkill"));
    if (!remove && (!description.trim() || !body.trim())) return data.setError(t("incomplete"));
    if (await change({ op: "skills", id, change: remove && item ? { action: "delete", id: item.id }
      : { action: item ? "edit" : "create", id: name, description, body } })) onClose();
  }
  return <View style={{ gap: 12 }}>
    {item ? <Muted {...{ theme }}>{item.id}</Muted> : <Field {...{ theme }} label={t("skillName")} value={name} onChangeText={setName} code maxLength={64} />}
    <Field {...{ theme }} label={t("skillDescription")} value={description} onChangeText={setDescription} maxLength={1024} />
    <Field {...{ theme }} label={t("skillBody")} value={body} onChangeText={setBody} multiline maxLength={32_000} />
    {item && <SettingsCard><SettingsSwitch label={t("enabled")} value={enabled} disabled={pending}
      onValueChange={(value) => void change({ op: "skills", id, change: { action: "toggle", id: item.id, enabled: value } })
        .then((result) => { if (result) setEnabled(value); })} /></SettingsCard>}
    {deleting && <Muted {...{ theme }}>{t("removeItem")}</Muted>}
    <EditorActions {...{ theme, data }} onClose={deleting ? () => setDeleting(false) : onClose}
      save={deleting ? undefined : () => void commit()}
      remove={item ? () => deleting ? void commit(true) : setDeleting(true) : undefined}>
      {item?.canRestore && !deleting && <Button {...{ theme }} label={t("restore")} disabled={pending}
        onPress={() => void change({ op: "skills", id, change: { action: "restore", id: item.id } }).then((result) => { if (result) onClose(); })} />}
    </EditorActions>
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
  return <View style={{ gap: 12 }}>
    {preview ? <SettingsCard>
      {preview.map((item, index) => <SettingsSwitch key={item.id + index} label={item.id} hint={[item.description, item.revision?.slice(0, 8)].filter(Boolean).join(" · ")}
        value={selected.includes(item.id)} onValueChange={(on) => setSelected((list) => on ? [...list, item.id] : list.filter((key) => key !== item.id))} />)}
    </SettingsCard> : <Field {...{ theme }} label={t("importSource")} value={source} onChangeText={setSource} code maxLength={2048} />}
    <EditorActions {...{ theme, data }} onClose={onClose}>
      <Button {...{ theme }} label={t(preview ? "import" : "preview")} primary
        disabled={pending || Boolean(preview && !selected.length)} onPress={() => {
          if (!preview) return void inspect();
          void change({ op: "skills", id, change: { action: "import", source, selected, revision: preview?.[0]?.revision } }).then((result) => { if (result) onClose(); });
        }} />
    </EditorActions>
  </View>;
}

function TaskEditor({ theme, id, data, item, locale, onClose, onRun }: Props & { item?: Task; onClose(): void; onRun(): void }) {
  const weekly = !item || /^(\d{1,2}) (\d{1,2}) \* \* ([0-6])$/.exec(item.cron);
  const [prompt, setPrompt] = useState(item?.prompt ?? "");
  const [name, setName] = useState(item?.name ?? "");
  const [cron, setCron] = useState(item?.cron ?? "");
  const [time, setTime] = useState(Array.isArray(weekly) ? weekly[2].padStart(2, "0") + ":" + weekly[1].padStart(2, "0") : "09:00");
  const [day, setDay] = useState(Array.isArray(weekly) ? Number(weekly[3]) : 1);
  const [deleting, setDeleting] = useState(false);
  const { t, change, pending } = data;
  const timezone = item?.timezone ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  async function save() {
    if (!prompt.trim() || (!weekly && !cron.trim())) return data.setError(t("incomplete"));
    if (weekly && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return data.setError(t("invalidTime"));
    const [hour, minutes] = time.split(":").map(Number);
    const result = await change({ op: "tasks", id, change: { action: "save", id: item?.id, name: name.trim() || undefined,
      prompt, cron: weekly ? minutes + " " + hour + " * * " + day : cron, timezone } });
    if (result) onClose();
  }
  async function action(action: "delete" | "pause" | "resume" | "run") {
    if (!item) return;
    if (!await change({ op: "tasks", id, change: { action, id: item.id } })) return;
    if (action === "run") onRun();
    else onClose();
  }
  return <View style={{ gap: 12 }}>
    <Field {...{ theme }} label={t("taskPrompt")} value={prompt} onChangeText={setPrompt} multiline maxLength={32_000} />
    <Field {...{ theme }} label={t("taskName")} value={name} onChangeText={setName} maxLength={80} />
    {weekly ? <>
      <Muted {...{ theme }}>{t("weekday")}</Muted>
      <View style={wrapRow}>{dayNames(locale).map((name, index) => <Pressable key={index} accessibilityRole="button"
        accessibilityState={{ selected: day === index }} onPress={() => setDay(index)}
        style={{ minHeight: 44, minWidth: 44, paddingHorizontal: 6, borderRadius: 9, alignItems: "center", justifyContent: "center",
          backgroundColor: day === index ? theme.colors.accent : theme.colors.surface1 }}>
        <Text style={{ color: day === index ? theme.colors.accentForeground : theme.colors.foreground }}>{name}</Text>
      </Pressable>)}</View>
      <Field {...{ theme }} label={t("time")} value={time} onChangeText={setTime} code maxLength={5} />
    </> : <Field {...{ theme }} label={t("cadence")} value={cron} onChangeText={setCron} code maxLength={100} />}
    <Muted {...{ theme }}>{timezone}</Muted>
    {deleting && <Muted {...{ theme }}>{t("removeItem")}</Muted>}
    <EditorActions {...{ theme, data }} onClose={deleting ? () => setDeleting(false) : onClose}
      save={deleting ? undefined : () => void save()}
      remove={item ? () => deleting ? void action("delete") : setDeleting(true) : undefined}>
      {item && item.status !== "completed" && !deleting && <>
        <Button {...{ theme }} label={t(item.status === "paused" ? "resume" : "pause")} disabled={pending}
          onPress={() => void action(item.status === "paused" ? "resume" : "pause")} />
        <Button {...{ theme }} label={t("run")} disabled={pending} onPress={() => void action("run")} />
      </>}
    </EditorActions>
  </View>;
}
