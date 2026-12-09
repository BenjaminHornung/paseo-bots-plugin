import { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { createHostChannelTransport } from "@getpaseo/client/node";
import { randomUUID } from "node:crypto";

export const PLUGIN_ID = "personal-assistants";

/**
 * Invoke a plugin RPC on a remote host through the local daemon's host relay.
 * `origin` is a connected DaemonClient to the local daemon.
 */
export function invokeRemotePluginRpc(
  origin: DaemonClient,
  serverId: string,
  method: string,
  input: unknown,
): Promise<unknown> {
  return withRemoteHost(origin, serverId, (remote) => remote.invokePluginRpc(PLUGIN_ID, method, input));
}

export function invokeRemoteBotList(origin: DaemonClient, serverId: string, method: string) {
  return withRemoteHost(origin, serverId, async (remote) => {
    const plugins = await remote.listPlugins();
    const plugin = plugins.find(({ id }) => id === PLUGIN_ID);
    if (!plugin || !plugin.enabled || plugin.status === "disabled") return { available: false as const };
    const output = await remote.invokePluginRpc(PLUGIN_ID, method, { op: "list", local: true });
    return { available: true as const, output };
  });
}

async function withRemoteHost<Result>(origin: DaemonClient, serverId: string, run: (remote: DaemonClient) => Promise<Result>): Promise<Result> {
  const scopeId = randomUUID();
  const routeId = await origin.openHostRoute(serverId, scopeId);
  const remote = new DaemonClient({
    url: "ws://routed-host/ws",
    clientId: scopeId,
    transportFactory: createHostChannelTransport(origin, serverId, scopeId, routeId),
    reconnect: { enabled: false },
  });
  try {
    await remote.connect();
    return await run(remote);
  } finally {
    await remote.close();
  }
}
