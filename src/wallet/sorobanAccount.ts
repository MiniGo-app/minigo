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
  authorizeEntry,
  hash as stellarHash,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { USDC_ISSUER } from "@minigo/wallet-sdk/core/assets.ts";
import type { AccountState, Balance } from "@minigo/wallet-sdk/core/horizon.ts";
import type { Signer } from "passkey-kit-sdk";
import { NETWORK } from "@/stellar/network";
import {
  PASSKEY_WASM_HASH,
  buildGenesisBindingChallenge,
  getDefaultDeployerKeypair,
  getWalletContractSpec,
  signChallengeWithPasskey,
  toBase64Url,
} from "@/wallet/passkey";

const SPONSOR_KEY = "minigo-testnet-sponsor";
const STROOPS = 10_000_000n;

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

/** Internal testnet fee-sponsor keypair, auto-funded via Friendbot so C... accounts need no G... UX. */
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

function buildSecp256r1Signer(keyIdBytes: Buffer, publicKey: Buffer): Signer {
  return {
    tag: "Secp256r1",
    values: [
      keyIdBytes,
      publicKey,
      [undefined],
      [undefined],
      { tag: "Persistent", values: undefined },
    ],
  };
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

export async function ensurePasskeyContractDeployed(params: {
  keyIdBytes: Buffer;
  publicKey: Buffer;
  contractId: string;
}): Promise<{ deployed: boolean; hash?: string }> {
  if (await isContractDeployed(params.contractId)) {
    return { deployed: true };
  }

  const server = getRpc();
  const sponsor = await getTestnetSponsor();
  const sponsorAccount = await server.getAccount(sponsor.publicKey());
  const deployer = getDefaultDeployerKeypair();
  const signer = buildSecp256r1Signer(params.keyIdBytes, params.publicKey);
  const challenge = buildGenesisBindingChallenge(params.contractId, signer, NETWORK.networkPassphrase);
  const { sig } = await signChallengeWithPasskey(challenge, toBase64Url(params.keyIdBytes));

  const spec = getWalletContractSpec(params.contractId, NETWORK.networkPassphrase);
  const signerScVal = spec.nativeToScVal(
    signer,
    xdr.ScSpecTypeDef.scSpecTypeUdt(new xdr.ScSpecTypeUdt({ name: "Signer" })),
  );
  const proofScVal = spec.nativeToScVal(
    sig,
    xdr.ScSpecTypeDef.scSpecTypeUdt(new xdr.ScSpecTypeUdt({ name: "Secp256r1Signature" })),
  );

  const tx = new TransactionBuilder(sponsorAccount, {
    fee: "100000",
    networkPassphrase: NETWORK.networkPassphrase,
  })
    .addOperation(
      Operation.createCustomContract({
        address: Address.fromString(deployer.publicKey()),
        wasmHash: Buffer.from(PASSKEY_WASM_HASH, "hex"),
        salt: Buffer.from(sha256(params.keyIdBytes)),
        constructorArgs: [signerScVal, proofScVal],
      }),
    )
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`Contract deploy simulation failed: ${sim.error}`);
  }

  const { sequence } = await server.getLatestLedger();
  const validUntil = sequence + 100;
  const authEntries = sim.result?.auth ?? [];
  const signedAuth = await Promise.all(
    authEntries.map((entry) =>
      entry.credentials.type === "sorobanCredentialsAddress"
        ? authorizeEntry(entry, deployer, validUntil, NETWORK.networkPassphrase)
        : Promise.resolve(entry),
    ),
  );

  const built = rpc.assembleTransaction(tx, sim).build();
  const invokeOp = built.operations[0] as unknown as { auth?: xdr.SorobanAuthorizationEntry[] };
  if (invokeOp && signedAuth.length > 0) {
    invokeOp.auth = signedAuth;
  }
  built.sign(sponsor);

  const hash = await submitAndWait(built.toXDR());
  return { deployed: true, hash };
}

async function querySacBalance(asset: Asset, ownerContractId: string): Promise<string> {
  try {
    const server = getRpc();
    const sacId = asset.contractId(NETWORK.networkPassphrase);
    const sac = new Contract(sacId);
    const dummyId = getDefaultDeployerKeypair().publicKey();
    const dummySource = await server.getAccount(dummyId).catch(() => null);
    const account = dummySource ?? new Account(dummyId, "0");
    const tx = new TransactionBuilder(account, {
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

export async function sendFromPasskeyWallet(params: {
  contractId: string;
  keyIdBytes: Buffer;
  keyIdBase64Url: string;
  to: string;
  asset: { isNative(): boolean; getCode(): string; getIssuer(): string };
  amount: string;
}): Promise<{ hash: string }> {
  const server = getRpc();
  const sponsor = await getTestnetSponsor();
  const sponsorAccount = await server.getAccount(sponsor.publicKey());
  const sdkAsset = toSdkAsset(params.asset);
  const sac = new Contract(sdkAsset.contractId(NETWORK.networkPassphrase));
  const stroops = toStroops(params.amount);

  const tx = new TransactionBuilder(sponsorAccount, {
    fee: "100000",
    networkPassphrase: NETWORK.networkPassphrase,
  })
    .addOperation(
      sac.call(
        "transfer",
        Address.fromString(params.contractId).toScVal(),
        Address.fromString(params.to).toScVal(),
        nativeToScVal(stroops, { type: "i128" }),
      ),
    )
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`Transfer simulation failed: ${sim.error}`);
  }

  const { sequence } = await server.getLatestLedger();
  const validUntil = sequence + 100;
  const authEntries = sim.result?.auth ?? [];
  const spec = getWalletContractSpec(params.contractId, NETWORK.networkPassphrase);

  const signedAuth: xdr.SorobanAuthorizationEntry[] = [];
  for (const entry of authEntries) {
    if (entry.credentials.type === "sorobanCredentialsAddress") {
      const addrCreds = entry.credentials.address;
      const entryAddr = Address.fromScAddress(addrCreds.address).toString();
      if (entryAddr === params.contractId) {
        const preimage = xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
          new xdr.HashIdPreimageSorobanAuthorization({
            networkId: stellarHash(Buffer.from(NETWORK.networkPassphrase, "utf8")),
            nonce: addrCreds.nonce,
            signatureExpirationLedger: validUntil,
            invocation: entry.rootInvocation,
          }),
        );
        const payloadHash = stellarHash(preimage.toXDR());
        const { sig } = await signChallengeWithPasskey(payloadHash, params.keyIdBase64Url);

        const sigMapEntry = new xdr.ScMapEntry({
          key: spec.nativeToScVal(
            { tag: "Secp256r1", values: [params.keyIdBytes] },
            xdr.ScSpecTypeDef.scSpecTypeUdt(new xdr.ScSpecTypeUdt({ name: "SignerKey" })),
          ),
          val: spec.nativeToScVal(
            { tag: "Secp256r1", values: [sig] },
            xdr.ScSpecTypeDef.scSpecTypeUdt(new xdr.ScSpecTypeUdt({ name: "Signature" })),
          ),
        });
        signedAuth.push(
          new xdr.SorobanAuthorizationEntry({
            credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
              new xdr.SorobanAddressCredentials({
                address: addrCreds.address,
                nonce: addrCreds.nonce,
                signatureExpirationLedger: validUntil,
                signature: xdr.ScVal.scvVec([xdr.ScVal.scvMap([sigMapEntry])]),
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

  const assembled = rpc.assembleTransaction(tx, sim).build();
  const op = assembled.operations[0] as unknown as { auth?: xdr.SorobanAuthorizationEntry[] };
  if (op && signedAuth.length > 0) op.auth = signedAuth;

  const resim = await server.simulateTransaction(assembled);
  if (rpc.Api.isSimulationError(resim)) {
    throw new Error(`Passkey authorization failed: ${resim.error}`);
  }
  const finalTx = rpc.assembleTransaction(assembled, resim).build();
  finalTx.sign(sponsor);

  const hash = await submitAndWait(finalTx.toXDR());
  return { hash };
}
