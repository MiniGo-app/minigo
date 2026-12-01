import { jsonResponse, optionsResponse } from "@/lib/http";
import { NETWORK_PASSPHRASE, SOROBAN_RPC_URL, getSponsor } from "@/lib/stellar";

export async function OPTIONS() {
  return optionsResponse();
}

export async function GET() {
  try {
    const sponsor = await getSponsor();
    return jsonResponse({
      sponsorPublicKey: sponsor.publicKey(),
      networkPassphrase: NETWORK_PASSPHRASE,
      sorobanRpcUrl: SOROBAN_RPC_URL,
    });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : "Sponsor unavailable" }, 500);
  }
}
