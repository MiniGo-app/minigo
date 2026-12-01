import { parseLocalIntent, type AssistantToolCall, type MiniAppCatalogItem } from "./tools";

const BACKEND_URL = (process.env.EXPO_PUBLIC_BACKEND_URL || "https://api.minigo.app").replace(/\/+$/, "");
export const ASSISTANT_URL = process.env.EXPO_PUBLIC_ASSISTANT_URL || (BACKEND_URL ? `${BACKEND_URL}/assistant` : "");

export type ChatTurn = {
  role: "user" | "assistant";
  text: string;
};

export type AssistantResponse = {
  reply: string;
  toolCalls: AssistantToolCall[];
};

export async function askAssistant(params: {
  message: string;
  history: ChatTurn[];
  activeAppId: string | null;
  catalog: MiniAppCatalogItem[];
}): Promise<AssistantResponse> {
  if (ASSISTANT_URL) {
    try {
      const response = await fetch(ASSISTANT_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: params.message,
          history: params.history.slice(-8),
          activeAppId: params.activeAppId,
          catalog: params.catalog,
        }),
      });
      if (response.ok) {
        const data = (await response.json()) as {
          reply?: string;
          toolCalls?: AssistantToolCall[];
        };
        return {
          reply: data.reply?.trim() || "Done.",
          toolCalls: Array.isArray(data.toolCalls) ? data.toolCalls : [],
        };
      }
    } catch {
      // Fall through to local intent router when offline or unreachable.
    }
  }

  const local = parseLocalIntent(params.message, {
    activeAppId: params.activeAppId,
    catalog: params.catalog,
  });

  if (local) {
    return {
      reply: local.reply,
      toolCalls: local.toolCall ? [local.toolCall] : [],
    };
  }

  return {
    reply: params.activeAppId
      ? "Try commands like \"click Play\", \"fill amount with 5\", or \"check my balance\"."
      : "I can open mini-apps (e.g. \"open TabSplit\"), check your balance, or prepare a payment (\"send 5 USDC to G...\").",
    toolCalls: [],
  };
}
