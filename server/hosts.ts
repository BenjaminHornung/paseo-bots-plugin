import { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { createHostChannelTransport } from "@getpaseo/client/node";
import { randomUUID } from "node:crypto";

export const PLUGIN_ID = "personal-assistants";

/**
 * Invoke a plugin RPC on a remote host through the local daemon's host relay.
 * `origin` is a connected DaemonClient to the local daemon.
 */
export async function invokeRemotePluginRpc(
  origin: DaemonClient,
  serverId: string,
  method: string,
  input: unknown,
): Promise<unknown> {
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
    return await remote.invokePluginRpc(PLUGIN_ID, method, input);
  } finally {
    await remote.close();
  }
}
