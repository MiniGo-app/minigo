import { Transaction, TransactionBuilder, rpc } from "@stellar/stellar-sdk";
import { jsonResponse, optionsResponse } from "@/lib/http";
import { NETWORK_PASSPHRASE, getSponsor, rpcServer, submitAndWait } from "@/lib/stellar";

export async function OPTIONS() {
  return optionsResponse();
}

export async function POST(request: Request) {
  let body: { xdr?: unknown };
  try {
    body = (await request.json()) as { xdr?: unknown };
  } catch {
    return jsonResponse({ error: "Invalid JSON" }, 400);
  }

  const xdrStr = typeof body.xdr === "string" ? body.xdr.trim() : "";
  if (!xdrStr) return jsonResponse({ error: "Missing xdr" }, 400);

  try {
    const sponsor = await getSponsor();
    const tx = TransactionBuilder.fromXDR(xdrStr, NETWORK_PASSPHRASE) as Transaction;
    const sim = await rpcServer.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      return jsonResponse({ error: sim.error }, 400);
    }
    const finalTx = rpc.assembleTransaction(tx, sim).build();
    finalTx.sign(sponsor);
    const outcome = await submitAndWait(finalTx);
    return jsonResponse(outcome);
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : "Submit failed" }, 500);
  }
}
