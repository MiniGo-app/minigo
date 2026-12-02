import AsyncStorage from "@react-native-async-storage/async-storage";
import { sha256 } from "@noble/hashes/sha2.js";
import { Asset as BaseAsset } from "@stellar/stellar-base";
import {
  Account,
  Address,
  Asset,
  Contract,
  Keypair,
  Operation,
  StrKey,
  TransactionBuilder,
  hash as stellarHash,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { USDC_ISSUER } from "@minigo/wallet-sdk/core/assets.ts";
import type { AccountState, Balance } from "@minigo/wallet-sdk/core/horizon.ts";
import { NETWORK } from "@/stellar/network";
import { MINIGO_FACTORY_ID, signChallengeWithPasskey } from "@/wallet/passkey";

const SPONSOR_KEY = "minigo-testnet-sponsor";
const BACKEND_URL = (process.env.EXPO_PUBLIC_BACKEND_URL || "https://api.minigo.app").replace(/\/+$/, "");
const STROOPS = 10_000_000n;
const DUMMY_SOURCE_ID = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

let rpcClient: rpc.Server | null = null;
function getRpc(): rpc.Server {
  if (!rpcClient) rpcClient = new rpc.Server(NETWORK.sorobanRpcUrl);
  return rpcClient;
}

export function isContractAddress(address: string | undefined | null): boolean {
  return Boolean(address && StrKey.isValidContract(address.trim()));
}

function toSdkAsset(asset: { isNative(): boolean; getCode(): string; getIssuer(): string }): Asset {
  return asset.isNative() ? Asset.native() : new Asset(asset.getCode(), asset.getIssuer());
}

/** Internal testnet fee-sponsor keypair, auto-funded via Friendbot when BACKEND_URL is not configured. */
async function getTestnetSponsor(): Promise<Keypair> {
  const secret = await AsyncStorage.getItem(SPONSOR_KEY);
  let kp: Keypair;
  if (secret) {
    kp = Keypair.fromSecret(secret);
  } else {
    kp = Keypair.random();
    await AsyncStorage.setItem(SPONSOR_KEY, kp.secret());
  }

  const res = await fetch(`${NETWORK.networkUrl}/accounts/${kp.publicKey()}`);
  if (res.status === 404) {
    const friendbot = NETWORK.friendbotUrl ?? "https://friendbot.stellar.org";
    const fb = await fetch(`${friendbot}?addr=${encodeURIComponent(kp.publicKey())}`);
    if (!fb.ok) throw new Error("Friendbot couldn't fund testnet sponsor.");
  }
  return kp;
}

async function relayerPost<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${BACKEND_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || `Relayer error (${res.status})`);
  return data;
}

export async function isContractDeployed(contractId: string): Promise<boolean> {
  const key = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: Address.fromString(contractId).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
  const res = await getRpc().getLedgerEntries(key);
  return res.entries.length > 0;
}

export async function getContractPublicKey(contractId: string): Promise<Buffer> {
  const server = getRpc();
  const wallet = new Contract(contractId);
  const tx = new TransactionBuilder(new Account(DUMMY_SOURCE_ID, "0"), {
    fee: "100",
    networkPassphrase: NETWORK.networkPassphrase,
  })
    .addOperation(wallet.call("public_key"))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim) || !sim.result?.retval) {
    throw new Error("Could not read passkey public key from smart account.");
  }
  return Buffer.from(scValToNative(sim.result.retval) as Uint8Array);
}

async function submitAndWait(signedXdr: string): Promise<string> {
  const server = getRpc();
  const tx = TransactionBuilder.fromXDR(signedXdr, NETWORK.networkPassphrase);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") {
    throw new Error("Transaction rejected by Stellar Testnet.");
  }
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const result = await server.getTransaction(sent.hash);
    if (result.status === "SUCCESS") return sent.hash;
    if (result.status === "FAILED") throw new Error("Transaction failed on Stellar Testnet.");
    await new Promise((r) => setTimeout(r, 1200));
  }
  throw new Error("Timed out waiting for Stellar Testnet confirmation.");
}

/** Deploys the C... SmartWallet via MiniGo Factory in one transaction (no second passkey prompt). */
export async function ensurePasskeyContractDeployed(params: {
  keyIdBytes: Buffer;
  publicKey: Buffer;
  contractId: string;
}): Promise<{ deployed: boolean; hash?: string }> {
  if (await isContractDeployed(params.contractId)) {
    return { deployed: true };
  }

  const factory = new Contract(MINIGO_FACTORY_ID);
  const salt = Buffer.from(sha256(params.keyIdBytes));
  const deployOp = factory.call(
    "deploy",
    xdr.ScVal.scvBytes(params.publicKey),
    xdr.ScVal.scvBytes(salt),
  );

  if (BACKEND_URL) {
    const draftTx = new TransactionBuilder(new Account(DUMMY_SOURCE_ID, "0"), {
      fee: "100000",
      networkPassphrase: NETWORK.networkPassphrase,
    })
      .addOperation(deployOp)
      .setTimeout(30)
      .build();
    const prep = await relayerPost<{ xdr: string }>("/relayer/prepare", { xdr: draftTx.toXDR() });
    const res = await relayerPost<{ hash: string }>("/relayer/submit", { xdr: prep.xdr });
    return { deployed: true, hash: res.hash };
  }

  const server = getRpc();
  const sponsor = await getTestnetSponsor();
  const sponsorAccount = await server.getAccount(sponsor.publicKey());
  const tx = new TransactionBuilder(sponsorAccount, {
    fee: "100000",
    networkPassphrase: NETWORK.networkPassphrase,
  })
    .addOperation(deployOp)
    .setTimeout(30)
    .build();

  const prepared = await server.prepareTransaction(tx);
  prepared.sign(sponsor);
  const hash = await submitAndWait(prepared.toXDR());
  return { deployed: true, hash };
}

async function querySacBalance(asset: Asset, ownerContractId: string): Promise<string> {
  try {
    const server = getRpc();
    const sac = new Contract(asset.contractId(NETWORK.networkPassphrase));
    const tx = new TransactionBuilder(new Account(DUMMY_SOURCE_ID, "0"), {
      fee: "100",
      networkPassphrase: NETWORK.networkPassphrase,
    })
      .addOperation(sac.call("balance", Address.fromString(ownerContractId).toScVal()))
      .setTimeout(30)
      .build();

    const sim = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationSuccess(sim) && sim.result?.retval) {
      const raw = BigInt(scValToNative(sim.result.retval));
      const whole = raw / STROOPS;
      const frac = (raw % STROOPS).toString().padStart(7, "0");
      return `${whole}.${frac}`;
    }
  } catch {
    // Fall back to 0 if asset SAC hasn't been initialized yet.
  }
  return "0";
}

export async function loadSorobanBalances(contractId: string): Promise<AccountState> {
  const usdcSdk = new Asset("USDC", USDC_ISSUER[NETWORK.network]);
  const [xlmBal, usdcBal, ledgerInfo] = await Promise.all([
    querySacBalance(Asset.native(), contractId),
    querySacBalance(usdcSdk, contractId),
    getRpc().getLatestLedger().catch(() => ({ sequence: 0 })),
  ]);

  const balances: Balance[] = [{ asset: BaseAsset.native(), balance: xlmBal }];
  if (Number(usdcBal) > 0) {
    balances.push({ asset: new BaseAsset("USDC", USDC_ISSUER[NETWORK.network]), balance: usdcBal });
  }

  return {
    exists: true,
    sequence: "0",
    balances,
    subentries: 0,
    sponsoring: 0,
    sponsored: 0,
    baseReserve: 0,
    lastModifiedLedger: ledgerInfo.sequence,
  };
}

function toStroops(amount: string): bigint {
  const [whole = "0", frac = ""] = amount.trim().split(".");
  const padded = `${frac}0000000`.slice(0, 7);
  return BigInt(whole || "0") * STROOPS + BigInt(padded);
}

export async function fundContractWithTestnetFaucet(contractId: string): Promise<string> {
  if (BACKEND_URL) {
    const res = await relayerPost<{ hash: string }>("/relayer/faucet", { address: contractId });
    return res.hash;
  }

  const server = getRpc();
  const sponsor = await getTestnetSponsor();
  const sponsorAccount = await server.getAccount(sponsor.publicKey());
  const xlmSac = new Contract(Asset.native().contractId(NETWORK.networkPassphrase));

  const tx = new TransactionBuilder(sponsorAccount, {
    fee: "100000",
    networkPassphrase: NETWORK.networkPassphrase,
  })
    .addOperation(
      xlmSac.call(
        "transfer",
        Address.fromString(sponsor.publicKey()).toScVal(),
        Address.fromString(contractId).toScVal(),
        nativeToScVal(100n * STROOPS, { type: "i128" }),
      ),
    )
    .setTimeout(30)
    .build();

  const prepared = await server.prepareTransaction(tx);
  prepared.sign(sponsor);
  return submitAndWait(prepared.toXDR());
}

/** Encodes SmartWallet's `PasskeySignature` struct as a canonical Soroban ScMap (keys sorted alphabetically). */
function encodePasskeySignatureScVal(params: {
  publicKey: Buffer;
  authenticatorData: Buffer;
  clientDataJSON: Buffer;
  signature: Buffer;
}): xdr.ScVal {
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("authenticator_data"), val: xdr.ScVal.scvBytes(params.authenticatorData) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("client_data_json"), val: xdr.ScVal.scvBytes(params.clientDataJSON) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("public_key"), val: xdr.ScVal.scvBytes(params.publicKey) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("signature"), val: xdr.ScVal.scvBytes(params.signature) }),
  ]);
}

export async function sendFromPasskeyWallet(params: {
  contractId: string;
  keyIdBase64Url: string;
  publicKey: Buffer;
  to: string;
  asset: { isNative(): boolean; getCode(): string; getIssuer(): string };
  amount: string;
}): Promise<{ hash: string }> {
  const server = getRpc();
  const sdkAsset = toSdkAsset(params.asset);
  const sac = new Contract(sdkAsset.contractId(NETWORK.networkPassphrase));
  const stroops = toStroops(params.amount);
  const transferOp = sac.call(
    "transfer",
    Address.fromString(params.contractId).toScVal(),
    Address.fromString(params.to).toScVal(),
    nativeToScVal(stroops, { type: "i128" }),
  );

  let builtTx: ReturnType<TransactionBuilder["build"]>;
  let authEntries: xdr.SorobanAuthorizationEntry[] = [];
  let validUntil = 0;
  let localSponsor: Keypair | null = null;

  if (BACKEND_URL) {
    const draftTx = new TransactionBuilder(new Account(DUMMY_SOURCE_ID, "0"), {
      fee: "100000",
      networkPassphrase: NETWORK.networkPassphrase,
    })
      .addOperation(transferOp)
      .setTimeout(30)
      .build();
    const prep = await relayerPost<{ xdr: string; latestLedger: number }>("/relayer/prepare", { xdr: draftTx.toXDR() });
    builtTx = TransactionBuilder.fromXDR(prep.xdr, NETWORK.networkPassphrase) as ReturnType<TransactionBuilder["build"]>;
    validUntil = prep.latestLedger + 100;
    const op = builtTx.operations[0] as unknown as { auth?: xdr.SorobanAuthorizationEntry[] };
    authEntries = op?.auth ?? [];
  } else {
    localSponsor = await getTestnetSponsor();
    const sponsorAccount = await server.getAccount(localSponsor.publicKey());
    const tx = new TransactionBuilder(sponsorAccount, {
      fee: "100000",
      networkPassphrase: NETWORK.networkPassphrase,
    })
      .addOperation(transferOp)
      .setTimeout(30)
      .build();

    const sim = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(`Transfer simulation failed: ${sim.error}`);
    }
    const { sequence } = await server.getLatestLedger();
    validUntil = sequence + 100;
    authEntries = sim.result?.auth ?? [];
    builtTx = rpc.assembleTransaction(tx, sim).build();
  }

  const signedAuth: xdr.SorobanAuthorizationEntry[] = [];
  for (const entry of authEntries) {
    const creds = entry.credentials as unknown as {
      type?: string;
      address?: xdr.SorobanAddressCredentials;
      addressV2?: xdr.SorobanAddressCredentials;
    };
    const addrCreds =
      creds.type === "sorobanCredentialsAddress"
        ? creds.address
        : creds.type === "sorobanCredentialsAddressV2"
          ? creds.addressV2
          : undefined;
    if (addrCreds) {
      const entryAddr = Address.fromScAddress(addrCreds.address).toString();
      if (entryAddr === params.contractId) {
        const nonceVal = xdr.Int64.fromString(addrCreds.nonce.toString());
        const preimage = xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
          new xdr.HashIdPreimageSorobanAuthorization({
            networkId: stellarHash(Buffer.from(NETWORK.networkPassphrase, "utf8")),
            nonce: nonceVal,
            signatureExpirationLedger: validUntil,
            invocation: entry.rootInvocation,
          }),
        );
        const payloadHash = stellarHash(preimage.toXDR());
        const assertion = await signChallengeWithPasskey(payloadHash, params.keyIdBase64Url);
        const sigVal = encodePasskeySignatureScVal({
          publicKey: params.publicKey,
          authenticatorData: assertion.authenticatorData,
          clientDataJSON: assertion.clientDataJSON,
          signature: assertion.signature,
        });
        signedAuth.push(
          new xdr.SorobanAuthorizationEntry({
            credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
              new xdr.SorobanAddressCredentials({
                address: addrCreds.address,
                nonce: nonceVal,
                signatureExpirationLedger: validUntil,
                signature: sigVal,
              }),
            ),
            rootInvocation: entry.rootInvocation,
          }),
        );
        continue;
      }
    }
    signedAuth.push(entry);
  }

  const op = builtTx.operations[0] as unknown as {
    func: xdr.HostFunction;
    auth?: xdr.SorobanAuthorizationEntry[];
  };
  const sorobanData = (builtTx as unknown as { sorobanData?: xdr.SorobanTransactionData }).sorobanData;
  const signedTx =
    op && signedAuth.length > 0
      ? new TransactionBuilder(new Account(builtTx.source, String(BigInt(builtTx.sequence) - 1n)), {
          fee: builtTx.fee,
          networkPassphrase: NETWORK.networkPassphrase,
          sorobanData,
        })
          .addOperation(Operation.invokeHostFunction({ func: op.func, auth: signedAuth }))
          .setTimeout(30)
          .build()
      : builtTx;

  if (BACKEND_URL) {
    const res = await relayerPost<{ hash: string }>("/relayer/submit", { xdr: signedTx.toXDR() });
    return { hash: res.hash };
  }

  const resim = await server.simulateTransaction(signedTx);
  if (rpc.Api.isSimulationError(resim)) {
    throw new Error(`Passkey authorization failed: ${resim.error}`);
  }
  const finalTx = rpc.assembleTransaction(signedTx, resim).build();
  if (!localSponsor) throw new Error("Missing testnet sponsor");
  finalTx.sign(localSponsor);

  const hash = await submitAndWait(finalTx.toXDR());
  return { hash };
}
