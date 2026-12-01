import { Keypair, Networks, Transaction, rpc } from "@stellar/stellar-sdk";

export const NETWORK_PASSPHRASE = process.env.STELLAR_NETWORK_PASSPHRASE || Networks.TESTNET;
export const HORIZON_URL = process.env.STELLAR_HORIZON_URL || "https://horizon-testnet.stellar.org";
export const SOROBAN_RPC_URL = process.env.STELLAR_SOROBAN_RPC_URL || "https://soroban-testnet.stellar.org";
export const FRIENDBOT_URL = process.env.STELLAR_FRIENDBOT_URL || "https://friendbot.stellar.org";
const SPONSOR_SECRET = process.env.SPONSOR_SECRET || "";

export const STROOPS = 10_000_000n;
export const rpcServer = new rpc.Server(SOROBAN_RPC_URL);

let sponsorKeypair: Keypair | null = SPONSOR_SECRET ? Keypair.fromSecret(SPONSOR_SECRET) : null;

export async function getSponsor(): Promise<Keypair> {
  if (!sponsorKeypair) {
    sponsorKeypair = Keypair.random();
  }
  const pub = sponsorKeypair.publicKey();
  const res = await fetch(`${HORIZON_URL}/accounts/${pub}`);
  if (res.status === 404) {
    if (NETWORK_PASSPHRASE !== Networks.TESTNET) {
      throw new Error("Sponsor account is not funded on mainnet.");
    }
    const fb = await fetch(`${FRIENDBOT_URL}?addr=${encodeURIComponent(pub)}`);
    if (!fb.ok) throw new Error("Friendbot failed to fund sponsor account.");
  }
  return sponsorKeypair;
}

export async function submitAndWait(tx: Transaction) {
  const sent = await rpcServer.sendTransaction(tx);
  if (sent.status === "ERROR") {
    throw new Error("Transaction rejected by Stellar RPC.");
  }
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const result = await rpcServer.getTransaction(sent.hash);
    if (result.status === "SUCCESS") return { hash: sent.hash, status: "SUCCESS", ledger: result.ledger };
    if (result.status === "FAILED") throw new Error("Transaction failed on Stellar.");
    await new Promise((r) => setTimeout(r, 1200));
  }
  throw new Error("Timed out waiting for Stellar confirmation.");
}
