import assert from "node:assert/strict";
import test from "node:test";
import { findMiniAppByQuery, parseLocalIntent, type MiniAppCatalogItem } from "../src/assistant/tools.ts";

const CATALOG: MiniAppCatalogItem[] = [
  {
    id: "tab-split",
    name: "TabSplit",
    shortName: "TabSplit",
    detail: "Group bill splitting & one-tap payment requests",
    category: "Finance",
    tags: ["split", "bills", "dining", "group"],
  },
  {
    id: "star-mines",
    name: "StarMines",
    shortName: "StarMines",
    detail: "5x5 cosmic minefield: uncover gems & cash out",
    category: "Rewards",
    tags: ["game", "arcade", "mines"],
  },
  {
    id: "vault-box",
    name: "VaultBox",
    shortName: "VaultBox",
    detail: "Goal savings & time-locked escrow vaults",
    category: "Finance",
    tags: ["vault", "savings", "lock"],
  },
];

test("findMiniAppByQuery matches by name and tags", () => {
  assert.equal(findMiniAppByQuery("tabsplit", CATALOG)?.id, "tab-split");
  assert.equal(findMiniAppByQuery("split a dining bill", CATALOG)?.id, "tab-split");
  assert.equal(findMiniAppByQuery("save in a vault", CATALOG)?.id, "vault-box");
  assert.equal(findMiniAppByQuery("unknown xyz", CATALOG), null);
});

test("parseLocalIntent opens a requested mini-app", () => {
  const res = parseLocalIntent("open StarMines", { activeAppId: null, catalog: CATALOG });
  assert.deepEqual(res?.toolCall, { name: "open_mini_app", args: { appId: "star-mines" } });
});

test("parseLocalIntent prepares a Stellar payment without auto-sending", () => {
  const addr = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
  const res = parseLocalIntent(`send 12.5 usdc to ${addr}`, { activeAppId: null, catalog: CATALOG });
  assert.deepEqual(res?.toolCall, {
    name: "prepare_payment",
    args: { to: addr, amount: "12.5", asset: "USDC" },
  });
});

test("parseLocalIntent routes balance and navigation queries", () => {
  assert.deepEqual(parseLocalIntent("what is my balance", { activeAppId: null, catalog: CATALOG })?.toolCall, {
    name: "get_balances",
    args: {},
  });
  assert.deepEqual(parseLocalIntent("scan qr", { activeAppId: null, catalog: CATALOG })?.toolCall, {
    name: "navigate",
    args: { screen: "scan" },
  });
});

test("parseLocalIntent dispatches click and fill actions when a mini-app is active", () => {
  const click = parseLocalIntent("click Cash Out", { activeAppId: "star-mines", catalog: CATALOG });
  assert.deepEqual(click?.toolCall, {
    name: "run_mini_app_action",
    args: { action: "click_button", params: { text: "Cash Out" } },
  });

  const fill = parseLocalIntent("fill amount with 25", { activeAppId: "tab-split", catalog: CATALOG });
  assert.deepEqual(fill?.toolCall, {
    name: "run_mini_app_action",
    args: { action: "fill_input", params: { label: "amount", value: "25" } },
  });
});
