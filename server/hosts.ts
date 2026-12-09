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
    try {
      const output = await remote.invokePluginRpc(PLUGIN_ID, method, { op: "list", local: true });
      return { available: true as const, output };
    } catch (error) {
      // The daemon can use the same RPC error when an installed worker has failed.
      if (isUnavailablePlugin(error)) {
        const plugins = await remote.listPlugins().catch(() => undefined);
        if (plugins) {
          const plugin = plugins.find(({ id }) => id === PLUGIN_ID);
          if (!plugin || plugin.status === "disabled") return { available: false as const };
        }
      }
      throw error;
    }
  });
}

function isUnavailablePlugin(error: unknown): boolean {
  if (!(error instanceof Error) || !("requestType" in error) ||
    error.requestType !== "plugin.rpc.invoke.request" || !("code" in error) ||
    error.code !== "handler_error" || !("userMessage" in error) || typeof error.userMessage !== "string") return false;
  return [
    `Request failed: Plugin is not available: ${PLUGIN_ID}`,
    `Request failed: Unknown plugin: ${PLUGIN_ID}`,
    "Request failed: Unknown plugin",
  ].includes(error.userMessage);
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
