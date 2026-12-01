import { runAssistant } from "@/lib/assistant";
import { jsonResponse, optionsResponse } from "@/lib/http";

export async function OPTIONS() {
  return optionsResponse();
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const result = await runAssistant(body);
    return jsonResponse(result.data, result.status);
  } catch {
    return jsonResponse({ error: "Invalid JSON" }, 400);
  }
}
