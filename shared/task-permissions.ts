export function unattendedMode(modes: readonly { id: string }[], current?: string) {
  const unattended = modes.filter(({ id }) => ["full-access", "bypassPermissions", "yolo"].includes(id));
  return unattended.find(({ id }) => id === current)?.id ?? unattended[0]?.id;
}
