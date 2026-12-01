const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-flash-lite-latest";
const FALLBACK_MODELS = ["gemini-flash-lite-latest", "gemini-3.5-flash-lite", "gemini-3.8-flash"];

const GROQ_API_KEY = process.env.GROQ_API_KEY || "";
const GROQ_MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-120b";

const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY || "";
const OPENROUTER_MODEL = process.env.OPENROUTER_MODEL || "openrouter/free";

export const isAssistantConfigured = () => Boolean(GEMINI_API_KEY || GROQ_API_KEY || OPENROUTER_API_KEY);

const TOOL_DECLARATIONS = [
  {
    name: "open_mini_app",
    description: "Opens a MiniGo mini-app by its catalog ID.",
    parameters: {
      type: "object",
      properties: { appId: { type: "string" } },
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
    description: "Reads the user's current wallet balances and total USD value.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "prepare_payment",
    description: "Pre-fills the payment review screen. Never signs automatically; the user reviews and approves.",
    parameters: {
      type: "object",
      properties: {
        to: { type: "string" },
        amount: { type: "string" },
        asset: { type: "string" },
        memo: { type: "string" },
      },
      required: ["to", "amount"],
    },
  },
  {
    name: "run_mini_app_action",
    description: "Dispatches an action inside the currently open mini-app (e.g. fill_input, click_button, or custom action).",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string" },
        params: { type: "object" },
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
];

type CatalogItem = { id?: string; name?: string; detail?: string; tags?: string[] };
type HistoryTurn = { role?: string; text?: string };
type ToolCall = { name: string; args: Record<string, unknown> };

async function callGemini(systemPrompt: string, history: HistoryTurn[], message: string) {
  if (!GEMINI_API_KEY) return null;

  const contents = [
    ...history.map((turn) => ({
      role: turn.role === "assistant" ? "model" : "user",
      parts: [{ text: String(turn.text || "") }],
    })),
    { role: "user", parts: [{ text: message }] },
  ];

  const modelsToTry = [GEMINI_MODEL, ...FALLBACK_MODELS.filter((m) => m !== GEMINI_MODEL)];
  for (const model of modelsToTry) {
    try {
      const apiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents,
            tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
          }),
        },
      );
      const data = (await apiRes.json()) as {
        error?: { message?: string };
        candidates?: { content?: { parts?: { text?: string; functionCall?: { name?: string; args?: Record<string, unknown> } }[] } }[];
      };
      if (apiRes.ok) {
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const textParts: string[] = [];
        const toolCalls: ToolCall[] = [];
        for (const part of parts) {
          if (typeof part.text === "string" && part.text.trim()) textParts.push(part.text.trim());
          if (part.functionCall && typeof part.functionCall.name === "string") {
            toolCalls.push({ name: part.functionCall.name, args: part.functionCall.args || {} });
          }
        }
        const reply = textParts.join(" ") || (toolCalls.length > 0 ? "On it." : "How can I help?");
        return { ok: true as const, reply, toolCalls };
      }
      if (apiRes.status !== 404 && apiRes.status !== 503) {
        return { ok: false as const, error: data?.error?.message || "Gemini error" };
      }
    } catch {
      // Try next fallback model or backup provider.
    }
  }
  return { ok: false as const, error: "Gemini unavailable" };
}

async function callOpenAICompat(opts: {
  name: string;
  url: string;
  apiKey: string;
  model: string;
  extraHeaders?: Record<string, string>;
  systemPrompt: string;
  history: HistoryTurn[];
  message: string;
}) {
  if (!opts.apiKey) return null;

  const messages = [
    { role: "system", content: opts.systemPrompt },
    ...opts.history.map((turn) => ({
      role: turn.role === "assistant" ? "assistant" : "user",
      content: String(turn.text || ""),
    })),
    { role: "user", content: opts.message },
  ];

  try {
    const apiRes = await fetch(opts.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${opts.apiKey}`,
        ...opts.extraHeaders,
      },
      body: JSON.stringify({
        model: opts.model,
        messages,
        tools: TOOL_DECLARATIONS.map((fn) => ({ type: "function", function: fn })),
      }),
    });
    const data = (await apiRes.json()) as {
      error?: { message?: string };
      choices?: {
        message?: {
          content?: string | null;
          tool_calls?: { function?: { name?: string; arguments?: string } }[];
        };
      }[];
    };
    if (!apiRes.ok) {
      return { ok: false as const, error: data?.error?.message || `${opts.name} error` };
    }
    const msg = data?.choices?.[0]?.message;
    const toolCalls: ToolCall[] = [];
    for (const call of msg?.tool_calls || []) {
      const name = call.function?.name;
      if (!name) continue;
      let args: Record<string, unknown> = {};
      if (call.function?.arguments) {
        try {
          args = JSON.parse(call.function.arguments) as Record<string, unknown>;
        } catch {
          args = {};
        }
      }
      toolCalls.push({ name, args });
    }
    const reply = (msg?.content || "").trim() || (toolCalls.length > 0 ? "On it." : "How can I help?");
    return { ok: true as const, reply, toolCalls };
  } catch {
    return { ok: false as const, error: `Failed to reach ${opts.name} API` };
  }
}

export async function runAssistant(body: {
  message?: unknown;
  catalog?: unknown;
  activeAppId?: unknown;
  history?: unknown;
}): Promise<{ status: number; data: Record<string, unknown> }> {
  if (!isAssistantConfigured()) {
    return { status: 500, data: { error: "No assistant API key configured (GEMINI_API_KEY, GROQ_API_KEY, or OPENROUTER_API_KEY)" } };
  }

  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) return { status: 400, data: { error: "Missing message" } };

  const catalog = Array.isArray(body.catalog) ? (body.catalog as CatalogItem[]) : [];
  const activeAppId = typeof body.activeAppId === "string" ? body.activeAppId : null;
  const history = Array.isArray(body.history) ? (body.history as HistoryTurn[]).slice(-8) : [];

  const systemPrompt = [
    "You are the MiniGo wallet assistant. Be concise (1-2 sentences).",
    "Only call tools when the user asks to perform an action (open a mini-app, check balances, prepare a payment, navigate, or interact with the active mini-app); for general questions, reply directly in plain text.",
    "Never claim a payment was sent—prepare_payment only opens the review screen for the user to approve.",
    `Active mini-app: ${activeAppId || "none"}.`,
    `Available mini-apps: ${JSON.stringify(catalog.map((a) => ({ id: a.id, name: a.name, detail: a.detail, tags: a.tags })))}`,
  ].join("\n");

  const geminiResult = await callGemini(systemPrompt, history, message);
  if (geminiResult?.ok) {
    return { status: 200, data: { reply: geminiResult.reply, toolCalls: geminiResult.toolCalls } };
  }

  const groqResult = await callOpenAICompat({
    name: "Groq",
    url: "https://api.groq.com/openai/v1/chat/completions",
    apiKey: GROQ_API_KEY,
    model: GROQ_MODEL,
    systemPrompt,
    history,
    message,
  });
  if (groqResult?.ok) {
    return { status: 200, data: { reply: groqResult.reply, toolCalls: groqResult.toolCalls } };
  }

  const openRouterResult = await callOpenAICompat({
    name: "OpenRouter",
    url: "https://openrouter.ai/api/v1/chat/completions",
    apiKey: OPENROUTER_API_KEY,
    model: OPENROUTER_MODEL,
    extraHeaders: { "HTTP-Referer": "https://minigo.app", "X-Title": "MiniGo" },
    systemPrompt,
    history,
    message,
  });
  if (openRouterResult?.ok) {
    return { status: 200, data: { reply: openRouterResult.reply, toolCalls: openRouterResult.toolCalls } };
  }

  return {
    status: 502,
    data: { error: openRouterResult?.error || groqResult?.error || geminiResult?.error || "Upstream model error" },
  };
}
