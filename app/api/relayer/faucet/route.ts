import { Address, Asset, Contract, Networks, StrKey, TransactionBuilder, nativeToScVal } from "@stellar/stellar-sdk";
import { jsonResponse, optionsResponse } from "@/lib/http";
import { NETWORK_PASSPHRASE, STROOPS, getSponsor, rpcServer, submitAndWait } from "@/lib/stellar";

export async function OPTIONS() {
  return optionsResponse();
}

export async function POST(request: Request) {
  if (NETWORK_PASSPHRASE !== Networks.TESTNET) {
    return jsonResponse({ error: "Faucet is only available on Stellar Testnet" }, 403);
  }

  let body: { address?: unknown };
  try {
    body = (await request.json()) as { address?: unknown };
  } catch {
    return jsonResponse({ error: "Invalid JSON" }, 400);
  }

  const address = typeof body.address === "string" ? body.address.trim() : "";
  if (!StrKey.isValidContract(address) && !StrKey.isValidEd25519PublicKey(address)) {
    return jsonResponse({ error: "Invalid Stellar address" }, 400);
  }

  try {
    const sponsor = await getSponsor();
    const sponsorAccount = await rpcServer.getAccount(sponsor.publicKey());
    const xlmSac = new Contract(Asset.native().contractId(NETWORK_PASSPHRASE));
    const tx = new TransactionBuilder(sponsorAccount, {
      fee: "100000",
      networkPassphrase: NETWORK_PASSPHRASE,
    })
      .addOperation(
        xlmSac.call(
          "transfer",
          Address.fromString(sponsor.publicKey()).toScVal(),
          Address.fromString(address).toScVal(),
          nativeToScVal(100n * STROOPS, { type: "i128" }),
        ),
      )
      .setTimeout(30)
      .build();

    const prepared = await rpcServer.prepareTransaction(tx);
    prepared.sign(sponsor);
    const outcome = await submitAndWait(prepared);
    return jsonResponse(outcome);
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : "Faucet transfer failed" }, 500);
  }
}
