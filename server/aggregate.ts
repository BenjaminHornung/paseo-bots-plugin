import type { Bot } from "../shared/bots";

const unavailablePluginRetryMs = 10 * 60_000;

export function createPeerBotList<Result>(list: (hostId: string) => Promise<Result | null>) {
  const probes = new Map<string, Promise<Result | null> | number>();
  return {
    retainOnlineHosts(onlineHostIds: ReadonlySet<string>) {
      for (const id of probes.keys()) if (!onlineHostIds.has(id)) probes.delete(id);
    },
    async get(hostId: string): Promise<Result | null> {
      const previous = probes.get(hostId);
      if (typeof previous === "number") {
        if (performance.now() < previous) return null;
      } else if (previous) return previous;

      const request = list(hostId).then((result) => {
        if (result === null && probes.get(hostId) === request) probes.set(hostId, performance.now() + unavailablePluginRetryMs);
        return result;
      }).finally(() => {
        if (probes.get(hostId) === request) probes.delete(hostId);
      });
      probes.set(hostId, request);
      return request;
    },
  };
}

export type HostBots = {
  hostId: string;
  hostLabel: string;
  bots: Bot[];
};

/** Merge per-host bot lists into one list tagged with the owning host. */
export function mergeHostBots(entries: HostBots[], selfId: string): Bot[] {
  const ordered = [...entries].sort((a, b) => {
    if (a.hostId === selfId) return -1;
    if (b.hostId === selfId) return 1;
    return a.hostLabel.localeCompare(b.hostLabel);
  });
  return ordered.flatMap(({ hostId, hostLabel, bots }) =>
    bots.map((bot) => ({ ...bot, hostId, hostLabel })));
}
