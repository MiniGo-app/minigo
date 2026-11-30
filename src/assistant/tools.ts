export type MiniAppCatalogItem = {
  id: string;
  name: string;
  shortName: string;
  detail: string;
  category: string;
  tags: string[];
};

export type AssistantToolCall =
  | { name: "open_mini_app"; args: { appId: string } }
  | { name: "list_mini_apps"; args: { category?: string; query?: string } }
  | { name: "get_balances"; args: Record<string, never> }
  | { name: "prepare_payment"; args: { to: string; amount: string; asset?: string; memo?: string } }
  | { name: "run_mini_app_action"; args: { action: string; params?: Record<string, unknown> } }
  | { name: "navigate"; args: { screen: "home" | "send" | "apps" | "receive" | "scan" | "activity" | "settings" } };

export const ASSISTANT_TOOL_DECLARATIONS = [
  {
    name: "open_mini_app",
    description: "Opens a MiniGo mini-app by its catalog ID.",
    parameters: {
      type: "object",
      properties: {
        appId: { type: "string", description: "Catalog app ID, e.g. tab-split, star-mines, vault-box, lucky-wheel, flip-master." },
      },
      required: ["appId"],
    },
  },
  {
    name: "list_mini_apps",
    description: "Lists available mini-apps, optionally filtered by category or search query.",
    parameters: {
      type: "object",
      properties: {
        category: { type: "string", enum: ["Finance", "Social", "Rewards"] },
        query: { type: "string" },
      },
    },
  },
  {
    name: "get_balances",
    description: "Reads the user's current wallet asset balances and total USD value.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "prepare_payment",
    description: "Pre-fills the payment review screen. Never signs or sends automatically; the user must review and approve.",
    parameters: {
      type: "object",
      properties: {
        to: { type: "string", description: "Recipient Stellar G... address." },
        amount: { type: "string", description: "Plain decimal amount, e.g. 12.50" },
        asset: { type: "string", description: "Asset code: XLM or USDC (defaults to USDC)." },
        memo: { type: "string", description: "Optional payment memo." },
      },
      required: ["to", "amount"],
    },
  },
  {
    name: "run_mini_app_action",
    description: "Dispatches an action inside the currently open mini-app (e.g. fill_input, click_button, or custom mini-app action).",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", description: "Action name: fill_input, click_button, or a mini-app specific action." },
        params: { type: "object", description: "Action parameters such as { label, value } or { text }." },
      },
      required: ["action"],
    },
  },
  {
    name: "navigate",
    description: "Navigates to a wallet screen.",
    parameters: {
      type: "object",
      properties: {
        screen: { type: "string", enum: ["home", "send", "apps", "receive", "scan", "activity", "settings"] },
      },
      required: ["screen"],
    },
  },
] as const;

export function findMiniAppByQuery(query: string, catalog: MiniAppCatalogItem[]): MiniAppCatalogItem | null {
  const needle = query.trim().toLowerCase();
  if (!needle) return null;

  let best: MiniAppCatalogItem | null = null;
  let bestScore = 0;

  for (const app of catalog) {
    let score = 0;
    const id = app.id.toLowerCase();
    const name = app.name.toLowerCase();
    if (id === needle || name === needle) score += 100;
    else if (name.includes(needle) || id.includes(needle)) score += 60;

    for (const token of needle.split(/\s+/).filter((t) => t.length > 1)) {
      if (name.includes(token) || id.includes(token)) score += 25;
      if (app.tags.some((tag) => tag.toLowerCase().includes(token))) score += 15;
      if (app.detail.toLowerCase().includes(token)) score += 8;
    }

    if (score > bestScore) {
      bestScore = score;
      best = app;
    }
  }

  return bestScore >= 15 ? best : null;
}

/**
 * Deterministic local intent router used as an offline fallback when no remote
 * assistant backend is configured.
 */
export function parseLocalIntent(
  input: string,
  context: { activeAppId: string | null; catalog: MiniAppCatalogItem[] },
): { reply: string; toolCall?: AssistantToolCall } | null {
  const text = input.trim();
  if (!text) return null;
  const lower = text.toLowerCase();

  // 1. Payment intent: "send 10 usdc to G..."
  const sendMatch = text.match(/\bsend\s+(\d+(?:\.\d+)?)\s*(xlm|usdc)?\s+to\s+(G[A-Z2-7]{55})\b/i);
  if (sendMatch) {
    const [, amount, asset = "USDC", to] = sendMatch;
    return {
      reply: `Prepared ${amount} ${asset.toUpperCase()} to ${to.slice(0, 6)}…${to.slice(-4)}. Review and approve to send.`,
      toolCall: { name: "prepare_payment", args: { to, amount, asset: asset.toUpperCase() } },
    };
  }

  // 2. Balance query
  if (/\b(balance|balances|how much|wallet value|holdings)\b/i.test(lower)) {
    return {
      reply: "Checking your current balances.",
      toolCall: { name: "get_balances", args: {} },
    };
  }

  // 3. Inside an open mini-app: click / tap / fill commands
  if (context.activeAppId) {
    const clickMatch = text.match(/^(?:click|tap|press)\s+(?:on\s+)?["']?(.+?)["']?$/i);
    if (clickMatch) {
      const target = clickMatch[1].trim();
      return {
        reply: `Tapping "${target}" in the open mini-app.`,
        toolCall: { name: "run_mini_app_action", args: { action: "click_button", params: { text: target } } },
      };
    }

    const fillMatch = text.match(/^(?:fill|enter|type|set)\s+["']?(.+?)["']?\s+(?:with|to|as)\s+["']?(.+?)["']?$/i);
    if (fillMatch) {
      const [, label, value] = fillMatch;
      return {
        reply: `Setting "${label.trim()}" to "${value.trim()}".`,
        toolCall: {
          name: "run_mini_app_action",
          args: { action: "fill_input", params: { label: label.trim(), value: value.trim() } },
        },
      };
    }
  }

  // 4. Open a mini-app
  const openMatch = text.match(/^(?:open|launch|start|play|go to)\s+(.+)$/i);
  if (openMatch) {
    const query = openMatch[1].trim();
    const matched = findMiniAppByQuery(query, context.catalog);
    if (matched) {
      return {
        reply: `Opening ${matched.name}.`,
        toolCall: { name: "open_mini_app", args: { appId: matched.id } },
      };
    }
  }

  // 5. Navigation
  if (/\b(scan|qr)\b/i.test(lower)) {
    return { reply: "Opening the QR scanner.", toolCall: { name: "navigate", args: { screen: "scan" } } };
  }
  if (/\b(receive|my address|deposit)\b/i.test(lower)) {
    return { reply: "Opening Receive.", toolCall: { name: "navigate", args: { screen: "receive" } } };
  }
  if (/\b(apps|mini apps|miniapps|catalog)\b/i.test(lower)) {
    return { reply: "Opening Mini Apps.", toolCall: { name: "navigate", args: { screen: "apps" } } };
  }
  if (/\b(activity|history|transactions)\b/i.test(lower)) {
    return { reply: "Opening Activity.", toolCall: { name: "navigate", args: { screen: "activity" } } };
  }
  if (/\b(settings|profile)\b/i.test(lower)) {
    return { reply: "Opening Settings.", toolCall: { name: "navigate", args: { screen: "settings" } } };
  }

  // 6. Fuzzy mini-app match (e.g. "split a dinner bill", "save money in a vault")
  const fuzzy = findMiniAppByQuery(text, context.catalog);
  if (fuzzy) {
    return {
      reply: `Opening ${fuzzy.name} (${fuzzy.detail}).`,
      toolCall: { name: "open_mini_app", args: { appId: fuzzy.id } },
    };
  }

  return null;
}
