import { TransactionBuilder, rpc } from "@stellar/stellar-sdk";
import { jsonResponse, optionsResponse } from "@/lib/http";
import { NETWORK_PASSPHRASE, getSponsor, rpcServer } from "@/lib/stellar";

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
    const sponsorAccount = await rpcServer.getAccount(sponsor.publicKey());
    const incoming = TransactionBuilder.fromXDR(xdrStr, NETWORK_PASSPHRASE);

    const builder = new TransactionBuilder(sponsorAccount, {
      fee: "100000",
      networkPassphrase: NETWORK_PASSPHRASE,
    });
    for (const op of incoming.operations) {
      builder.addOperation(op as unknown as Parameters<typeof builder.addOperation>[0]);
    }
    const tx = builder.setTimeout(30).build();
    const sim = await rpcServer.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      return jsonResponse({ error: sim.error }, 400);
    }
    const { sequence } = await rpcServer.getLatestLedger();
    const prepared = rpc.assembleTransaction(tx, sim).build();
    return jsonResponse({
      xdr: prepared.toXDR(),
      latestLedger: sequence,
      sponsorPublicKey: sponsor.publicKey(),
    });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : "Prepare failed" }, 500);
  }
}
