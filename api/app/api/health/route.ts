import { isAssistantConfigured } from "@/lib/assistant";
import { jsonResponse, optionsResponse } from "@/lib/http";
import { NETWORK_PASSPHRASE, SOROBAN_RPC_URL } from "@/lib/stellar";

export async function OPTIONS() {
  return optionsResponse();
}

export async function GET() {
  return jsonResponse({
    ok: true,
    networkPassphrase: NETWORK_PASSPHRASE,
    sorobanRpcUrl: SOROBAN_RPC_URL,
    assistantConfigured: isAssistantConfigured(),
  });
}
