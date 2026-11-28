import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import * as query from "@tanstack/react-query";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const { QueryClient, QueryClientProvider } = query;
const require = createRequire(import.meta.url);
let agentStatus = null;
let agentAttentionReason = null;
let focusedComposers = [];
let onAssistantChange;
const opened = { kind: "agent", id: "agent", hostId: "host", key: '["host","agent"]' };
const pressHandlers = new Map();
const pressStyles = new Map();
const requests = [];
const fixture = { id: "primary", name: "Ally", portrait: "pebble", color: "#80B9E8" };
const layouts = { compact: false, platform: "web" };
const theme = { colors: { foreground: "#282828", foregroundMuted: "#555", surface0: "#fff", surface1: "#eee", surface2: "#ddd" } };
const translator = (key) => key;
const element = (tag) => ({ children, accessibilityLabel, accessibilityState, testID }) => createElement(tag, {
  "aria-label": accessibilityLabel, "aria-selected": accessibilityState?.selected, "data-testid": testID,
}, children);
const cache = new QueryClient();
cache.setQueryData(["assistants", "list", "host"], { bots: [fixture] });
const stubs = {
  "@tanstack/react-query": query,
  "@getpaseo/plugin/client": {
    defineTranslations: () => ({ message: translator }),
    useTranslation: () => ({ t: translator, locale: "en" }),
    useRpc: () => async (request) => {
      requests.push(request);
      return request.op === "open" ? { agent: opened } : { bots: [fixture] };
    },
    useAgent: (id, select) => id === opened.id && agentStatus ? select({
      status: agentStatus, attentionReason: agentAttentionReason, requiresAttention: agentAttentionReason !== null,
    }) : null,
    useComposers: () => focusedComposers,
    useSubscription: (_, __, listener) => {
      onAssistantChange = listener;
      return { status: "live" };
    },
  },
  "@getpaseo/plugin/client/ui": {
    ScrollView: element("section"),
    Icon: () => null,
    // The host's kit calls useSidebarItemFrame, which throws in a sidebar view or screen.
    SidebarRow: () => { throw new Error("SidebarRow must render inside a sidebar item"); },
    SidebarSeparator: () => { throw new Error("SidebarSeparator must render inside a sidebar item"); },
  },
  "react-native": { Platform: { OS: "web" }, View: element("div"), Text: element("span"), ActivityIndicator: element("span"),
    Animated: { View: element("div"), Value: class { interpolate() { return "0deg"; } } },
    Pressable: ({ onPress, ...props }) => {
    pressHandlers.set(props.accessibilityLabel, onPress);
    const style = typeof props.style === "function" ? props.style({pressed: false}) : props.style;
    pressStyles.set(props.accessibilityLabel, style);
    return element("button")(props);
  } },
};
const modules = new Map();
function loadModule(path) {
  const file = [path, path + ".ts", path + ".tsx"].find((candidate) => ts.sys.fileExists(candidate));
  if (!file) throw new Error("Missing plugin source: " + path);
  if (modules.has(file)) return modules.get(file).exports;
  const module = { exports: {} };
  modules.set(file, module);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    fileName: file,
  });
  const resolveImport = (name) => name.startsWith(".") ? loadModule(resolve(dirname(file), name)) : stubs[name] ?? require(name);
  new Function("require", "module", "exports", outputText)(resolveImport, module, module.exports);
  return module.exports;
}

test("registers the assistant list in the default sidebar", () => {
  const contribute = loadModule(resolve(import.meta.dirname, "../index.client")).default;
  const registered = [];
  const client = new Proxy({ subscribe: () => Object.assign(() => {}, { ready: Promise.resolve() }) }, {
    get: (target, name) => target[name] ?? ((contribution) => {
      registered.push([name, contribution.id ?? contribution.kind]);
    }),
  });
  contribute(client);
  assert.deepEqual(registered, [["addSidebarHeaderItem", "assistants"], ["addSettingsScreen", "approvals"], ["addScreen", "open-chat"],
    ["addTimelineRenderer", "bot-schedule-result"], ["addTimelineRenderer", "bot-change-review"]]);
});

test("confirming a draft opens the oldest remaining draft in that chat", () => {
  const path = resolve(import.meta.dirname, "../client/reviews");
  modules.delete(path + ".tsx");
  stubs.react = { ...React, useSyncExternalStore: (_, snapshot) => snapshot(), useEffect() {}, useRef: () => ({ current: null }) };
  const { installReviews } = loadModule(path);
  delete stubs.react;
  modules.delete(path + ".tsx");

  const agentId = opened.id;
  const composer = {};
  focusedComposers = [composer];
  let update;
  let pill;
  let removed = false;
  const reviews = installReviews({
    subscribe(_, __, listener) {
      update = listener;
      return Object.assign(() => {}, { ready: Promise.resolve() });
    },
    addComposerPill({ button }) {
      pill = button;
      return { remove() { removed = true; } };
    },
    composers: () => [composer],
  });
  const scope = { agentId, botId: "bot", workspaceId: "workspace" };
  const publish = (...draftIds) => update({ scopes: draftIds.length ? [{ ...scope, draftIds }] : [] });
  const overlay = () => pill.icon({}).props.children[1];

  try {
    publish("first", "second", "third");
    pill.behavior.onPress();
    const current = overlay();
    assert.equal(current.props.active.id, "third");
    current.props.onConfirming?.(true);
    publish("first", "second");
    current.props.onResolved(undefined, [{ id: "first" }, { id: "second" }]);
    assert.equal(overlay()?.props?.active.id, "first");
    assert.equal(overlay().key, current.key, "advancing should keep the same dialog mounted");

    const next = overlay();
    next.props.onConfirming(true);
    next.props.onResolved(undefined, [{ id: "second" }]);
    publish("second");
    assert.equal(overlay()?.props.active.id, "second");

    const final = overlay();
    final.props.onConfirming(true);
    publish();
    final.props.onResolved(undefined, []);
    assert.ok(removed);
    assert.ok(!overlay());
  } finally {
    reviews.dispose();
    focusedComposers = [];
  }
});

test("a font-size change in the current window notifies mounted plugin UI", (t) => {
  const { getUiTypography, subscribeToUiTypography } = loadModule(resolve(import.meta.dirname, "../client/web"));
  t.mock.timers.enable({ apis: ["setInterval"] });
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  let size = 14;
  Object.defineProperty(globalThis, "localStorage", { configurable: true,
    value: { getItem: () => JSON.stringify({ uiBaseFontSize: size }) } });
  const sizes = [];
  const unsubscribe = subscribeToUiTypography(() => sizes.push(getUiTypography().fontSize));
  try {
    size = 20;
    t.mock.timers.tick(250);
    assert.deepEqual(sizes, [20]);
  } finally {
    unsubscribe();
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  }
});

function renderSidebar(options = {}) {
  const { AssistantSidebar } = loadModule(resolve(import.meta.dirname, "../client/sidebar"));
  return renderToStaticMarkup(createElement(QueryClientProvider, { client: cache },
    createElement(AssistantSidebar, {
      theme, layout: layouts, host: { id: "host", label: "Host" }, currentScreen: null, openScreen() {}, ...options,
    }),
  ));
}

test("renders the Bot list inline inside the default sidebar item", () => {
  assert.match(renderSidebar(), /Ally/);
});

test("shows running, then unread completion, then no badge after viewing", () => {
  const key = ["assistants", "list", "host"];
  const bot = { ...fixture, agentId: opened.id, unread: { id: "turn", failed: false } };
  try {
    cache.setQueryData(key, { bots: [bot] });
    agentStatus = "running";
    assert.match(renderSidebar(), /paseo-bot-status-running/);
    assert.doesNotMatch(renderSidebar(), /paseo-bot-status-finished/);
    agentStatus = "idle";
    assert.match(renderSidebar(), /paseo-bot-status-finished/);
    cache.setQueryData(key, { bots: [{ ...bot, unread: undefined }] });
    assert.doesNotMatch(renderSidebar(), /paseo-bot-status-/);
  } finally {
    cache.setQueryData(key, { bots: [fixture] });
    agentStatus = null;
  }
});

test("a mobile Bot with a review waiting shows the pending light until the last draft is resolved", () => {
  const key = ["assistants", "list", "host"];
  try {
    cache.setQueryData(key, { bots: [{ ...fixture, agentId: opened.id }] });
    agentStatus = "running";
    const layout = { compact: true, platform: "ios" };
    const reviewScopes = new Map([[opened.id, { draftIds: ["draft-one"] }]]);
    const waiting = renderSidebar({ layout, reviewScopes });
    assert.match(waiting, /aria-label="botPendingReview"[^>]*data-testid="paseo-bot-status-pending"/);
    assert.doesNotMatch(waiting, /paseo-bot-status-running/);
    assert.match(renderSidebar({ layout, reviewScopes: new Map() }), /paseo-bot-status-running-ring/);
    agentAttentionReason = "permission";
    assert.match(renderSidebar({ layout }), /aria-label="botPendingReview"[^>]*data-testid="paseo-bot-status-pending"/);
  } finally {
    cache.setQueryData(key, { bots: [fixture] });
    agentStatus = null;
    agentAttentionReason = null;
  }
});

test("a Bot row requests native chat navigation by agent reference", async () => {
  const events = [];
  const previousRequests = requests.length;
  renderSidebar({ openScreen: (request) => events.push(request) });
  pressHandlers.get("Ally")();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(requests.slice(previousRequests), [{ op: "open", id: fixture.id }, { op: "list" }]);
  assert.deepEqual(events, [{ screenId: "open-chat", params: { agentId: "agent", serverId: "host" } }]);
});


test("desktop conceals each Bot's settings at rest and touch layouts keep it visible", () => {
  const settings = "Ally · settings";
  renderSidebar();
  assert.equal(pressStyles.get(settings).opacity, 0);
  assert.equal(pressStyles.get("add").opacity, 1);
  for (const platform of ["ios", "android", "web"]) {
    renderSidebar({ layout: { compact: true, platform } });
    assert.equal(pressStyles.get(settings).opacity, 1);
  }
});

test("Bot groups get an expand control only after seven visible rows", () => {
  const key = ["assistants", "list", "host"];
  const extra = Array.from({ length: 7 }, (_, index) => ({
    ...fixture, id: "bot-" + index, name: "Bot " + (index + 2),
  }));
  try {
    cache.setQueryData(key, { bots: [fixture, ...extra.slice(0, 6)] });
    const shortList = renderSidebar();
    assert.match(shortList, /Bot 7/);
    assert.doesNotMatch(shortList, /showMore/);

    cache.setQueryData(key, { bots: [fixture, ...extra] });
    const longList = renderSidebar();
    assert.match(longList, /Ally/);
    assert.match(longList, /Bot 7/);
    assert.doesNotMatch(longList, /Bot 8/);
    assert.match(longList, /showMore/);
  } finally {
    cache.setQueryData(key, { bots: [fixture] });
  }
});


test("the sidebar selects the bot whose native chat is focused", () => {
  const key = ["assistants", "list", "host"];
  const second = { ...fixture, id: "second", name: "Launch Desk", agentId: "launch-agent" };
  cache.setQueryData(key, { bots: [{ ...fixture, agentId: "main-agent" }, second] });
  try {
    focusedComposers = [{ agent: { metadata: { "personal-assistants.bot-id": fixture.id } } }];
    assert.match(renderSidebar(), /aria-label="Ally" aria-selected="true"/);

    focusedComposers = [{ agent: { metadata: { "personal-assistants.bot-id": second.id } } }];
    const otherBot = renderSidebar();
    assert.match(otherBot, /aria-label="Launch Desk" aria-selected="true"/);
    assert.match(otherBot, /aria-label="Ally" aria-selected="false"/);

    focusedComposers = [{ agent: { metadata: {} } }];
    assert.doesNotMatch(renderSidebar(), /aria-selected="true"/);
  } finally {
    focusedComposers = [];
    cache.setQueryData(key, { bots: [fixture] });
  }
});

test("a task event refreshes only the tasks of the changed bot", () => {
  const list = ["assistants", "list", "host"];
  const tasks = ["assistants", fixture.id, "tasks"];
  const otherTasks = ["assistants", "other", "tasks"];
  const details = ["assistants", fixture.id, "details"];
  for (const key of [tasks, otherTasks, details]) cache.setQueryData(key, {});
  try {
    renderSidebar();
    onAssistantChange({ changed: true, target: { id: fixture.id, area: "tasks" } });
    assert.equal(cache.getQueryState(tasks).isInvalidated, true);
    for (const key of [list, otherTasks, details]) assert.equal(cache.getQueryState(key).isInvalidated, false);
  } finally {
    for (const key of [tasks, otherTasks, details]) cache.removeQueries({ queryKey: key });
    cache.setQueryData(list, { bots: [fixture] });
  }
});
