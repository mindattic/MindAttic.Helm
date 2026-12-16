// What Arrange and Tile lay out, and which chat windows they open (M.ORCH-T5352): terminal CLIs and CliLite chats only, in the
// sidebar's order. Run only when the owner asks: npm test.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { openChatWindowsOf, tileTabsOf } from "../src/renderer/sidebar/LoginMenu.tsx";
import { setOrchestratorNative } from "../src/renderer/native/index.ts";
import type { ChatRow } from "../src/renderer/dialogs/newCli.ts";
import type { SidebarMachine } from "../src/renderer/sidebar/sidebarNodes.ts";

const cli = (tabId: string, kind: string) => ({ tabId, title: tabId, kind });
const login = (email: string, clis: ReturnType<typeof cli>[]) => ({ email, clis });
const machine = (isThis: boolean, logins: ReturnType<typeof login>[]) => ({ isThis, logins }) as unknown as SidebarMachine;
const chat = (chatId: string, provider: string | null) => ({ chatId, provider, cwd: "D:\\r" }) as unknown as ChatRow;

const machines = [
  machine(true, [
    login("e@x", [cli("t1", "terminal"), cli("lite1", "chat"), cli("claude1", "chat"), cli("t2", "terminal")]),
    login("J@x", [cli("lite2", "chat"), cli("t3", "terminal")]),
  ]),
  machine(false, [login("p@x", [cli("peer1", "terminal"), cli("lite3", "chat")])]),
];
const chats = [chat("lite1", "Lite"), chat("claude1", "Claude"), chat("lite2", "lite"), chat("lite3", "Lite")];

afterEach(() => {
  setOrchestratorNative(undefined);
});

void test("tiling takes this machine's terminals and Lite chats in the sidebar's order, and leaves other chats out", () => {
  assert.deepEqual(tileTabsOf(machines, chats), ["t1", "lite1", "t2", "lite2", "t3"]);
});

void test("tiling one login takes its CLIs alone, its email matched without case", () => {
  assert.deepEqual(tileTabsOf(machines, chats, "j@X"), ["lite2", "t3"]);
  assert.deepEqual(tileTabsOf(machines, chats, "e@x"), ["t1", "lite1", "t2"]);
  assert.deepEqual(tileTabsOf(machines, chats, "nobody@x"), []);
});

void test("with no chats known, only the terminals are tiled; with no machines, nothing", () => {
  assert.deepEqual(tileTabsOf(machines, undefined), ["t1", "t2", "t3"]);
  assert.deepEqual(tileTabsOf(undefined, chats), []);
});

void test("the Lite chats among the tabs get their windows, in the tabs' order", async () => {
  const opened: (readonly string[])[] = [];
  setOrchestratorNative({
    openChatWindow: (ids: readonly string[]) => {
      opened.push(ids);
      return Promise.resolve([]);
    },
  } as never);
  await openChatWindowsOf(["lite2", "t1", "claude1", "lite1", "gone"], chats);
  assert.deepEqual(opened, [["lite2", "lite1"]]);
});

void test("no window is opened with no Lite chat among the tabs, or where the shell has no such call", async () => {
  let calls = 0;
  setOrchestratorNative({
    openChatWindow: () => {
      calls++;
      return Promise.resolve([]);
    },
  } as never);
  await openChatWindowsOf(["t1", "claude1"], chats);
  await openChatWindowsOf(["lite1"], undefined);
  assert.equal(calls, 0);
  setOrchestratorNative({} as never);
  await openChatWindowsOf(["lite1"], chats);
  setOrchestratorNative(undefined);
});
