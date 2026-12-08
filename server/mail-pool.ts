import { setTimeout, clearTimeout } from "node:timers";

import type { ImapFlow } from "imapflow";
import type { MailEndpoint } from "../shared/mail.ts";
import { imapAuthFailed, imapClient } from "./mail-imap.ts";

export const imapAccount = ({ host, port, user }: MailEndpoint) =>
  JSON.stringify([host.toLowerCase().replace(/\.$/, ""), port, user]);
const jitter = () => 0.85 + Math.random() * 0.3;
type Slot = { client: ImapFlow; endpoint: MailEndpoint; busy: boolean; expires?: ReturnType<typeof setTimeout> };
type Waiter = { endpoint: MailEndpoint; background: boolean; start(slot: Slot): void; reject(error: unknown): void };

export function createMailPool(signal: AbortSignal) {
  const slots = new Map<string, Slot>();
  const listeners = new Map<string, ImapFlow>();
  const waiters: Waiter[] = [];
  const attempts: (() => void)[] = [];
  const retries = new Map<string, { next: number; failures: number }>();
  let opening = 0;
  let foreground = 0;
  let background = 0;

  function connect(client: ImapFlow) {
    return new Promise<void>((resolve, reject) => {
      const start = () => {
        if (signal.aborted) { reject(new Error("MAIL_CONNECTION_FAILED")); return; }
        opening++;
        void client.connect().then(resolve, reject).finally(() => {
          opening--;
          attempts.shift()?.();
        });
      };
      if (opening < 2) start();
      else attempts.push(start);
    });
  }

  function forget(key: string, slot: Slot) {
    if (slots.get(key) === slot) slots.delete(key);
    clearTimeout(slot.expires);
    slot.client.close();
  }

  function backoff(key: string, error: unknown) {
    if (imapAuthFailed(error)) return;
    const failures = (retries.get(key)?.failures ?? 0) + 1;
    retries.set(key, { failures, next: Date.now() + jitter() * Math.min(300_000, 2000 * 2 ** Math.min(failures, 8)) });
  }

  function pump() {
    while (!signal.aborted) {
      const eligible = (request: Waiter) => !slots.get(imapAccount(request.endpoint))?.busy &&
        (!request.background || background < 3) &&
        (slots.size < 4 || [...slots.values()].some((slot) => !slot.busy));
      const preferred = waiters.findIndex((request) => eligible(request) && request.background === (foreground >= 4));
      const index = preferred >= 0 ? preferred : waiters.findIndex(eligible);
      if (index < 0) return;
      const [request] = waiters.splice(index, 1);
      const key = imapAccount(request.endpoint);
      let slot = slots.get(key);
      if (slot && (!slot.client.usable || JSON.stringify(slot.endpoint) !== JSON.stringify(request.endpoint))) {
        forget(key, slot);
        slot = undefined;
      }
      if (!slot && slots.size >= 4) {
        const free = [...slots].find(([, item]) => !item.busy);
        if (free) forget(...free);
      }
      try {
        if (!slot) {
          slot = { client: imapClient(request.endpoint), endpoint: request.endpoint, busy: true };
          slots.set(key, slot);
        }
      } catch (error) { request.reject(error); continue; }
      clearTimeout(slot.expires);
      slot.busy = true;
      if (request.background) { background++; foreground = 0; }
      else foreground++;
      request.start(slot);
    }
  }

  function use<T>(endpoint: MailEndpoint, backgroundWork: boolean, callback: (client: ImapFlow) => Promise<T>, force = false) {
    return new Promise<T>((resolve, reject) => {
      if (signal.aborted) { reject(new Error("MAIL_CONNECTION_FAILED")); return; }
      const key = imapAccount(endpoint);
      if (!force && (retries.get(key)?.next ?? 0) > Date.now()) { reject(new Error("MAIL_RECONNECTING")); return; }
      waiters.push({ endpoint, background: backgroundWork, reject, start: (slot) => {
        void (async () => {
          try {
            if (!slot.client.usable) {
              if (!force && (retries.get(key)?.next ?? 0) > Date.now()) throw new Error("MAIL_RECONNECTING");
              try { await connect(slot.client); }
              catch (error) { backoff(key, error); throw error; }
              retries.delete(key);
            }
            resolve(await callback(slot.client));
          } catch (error) { reject(error); }
          finally {
            if (backgroundWork) background--;
            if (signal.aborted || !slot.client.usable) forget(key, slot);
            else {
              slot.busy = false;
              slot.expires = setTimeout(() => { forget(key, slot); pump(); }, 20_000);
            }
            pump();
          }
        })();
      } });
      pump();
    });
  }

  async function idle(endpoint: MailEndpoint, changed: () => void) {
    const key = imapAccount(endpoint);
    if (signal.aborted || listeners.has(key) || listeners.size >= 8) return;
    if ((retries.get(key)?.next ?? 0) > Date.now()) throw new Error("MAIL_RECONNECTING");
    const client = imapClient(endpoint);
    listeners.set(key, client);
    client.on("exists", changed);
    client.on("close", () => {
      if (listeners.get(key) === client) listeners.delete(key);
      changed();
    });
    try {
      await connect(client);
      retries.delete(key);
      return client;
    } catch (error) {
      backoff(key, error);
      client.close();
      if (listeners.get(key) === client) listeners.delete(key);
      throw error;
    }
  }

  signal.addEventListener("abort", () => {
    for (const [key, slot] of slots) forget(key, slot);
    for (const client of listeners.values()) client.close();
    for (const request of waiters.splice(0)) request.reject(new Error("MAIL_CONNECTION_FAILED"));
    for (const start of attempts.splice(0)) start();
  }, { once: true });
  return { use, idle, counts: () => ({ idle: listeners.size, demand: slots.size, opening, queued: waiters.length }) };
}
