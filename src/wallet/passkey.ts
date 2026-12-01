import { p256 } from "@noble/curves/nist.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { Address, Keypair, StrKey, hash as stellarHash, xdr } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { getRandomBytes } from "expo-crypto";
import { Client as PasskeyClient, type Secp256r1Signature, type Signer } from "passkey-kit-sdk";
import * as Passkeys from "react-native-passkeys";

export const PASSKEY_RP_ID = "minigo.app";
export const PASSKEY_RP_NAME = "MiniGo";
export const PASSKEY_WASM_HASH = "fdefad64b96837147e1c333e51f537b696eab925e9f147e63d597c04e3c903f0";
export const DEFAULT_DEPLOYER_SEED = "kalepail";

const SECP256R1_GENESIS_DOMAIN = "secp256r1_genesis_v1";
const SECP256R1_BINDING_PAYLOAD_TYPE = "Secp256r1BindingPayload";
const SECP256R1_CURVE_ORDER = BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");
const HALF_CURVE_ORDER = SECP256R1_CURVE_ORDER >> 1n;

// Standard ASN.1 SPKI header for uncompressed P-256 public key (26 bytes + 65 bytes = 91 bytes).
const P256_SPKI_PREFIX = Buffer.from("3059301306072a8648ce3d020106082a8648ce3d030107034200", "hex");

export type PasskeyCredential = {
  keyIdBase64Url: string;
  keyIdBytes: Buffer;
  publicKey: Buffer; // 65-byte uncompressed SEC-1 (0x04 || x || y)
  contractId: string;
};

export type ConnectedPasskey = {
  keyIdBase64Url: string;
  keyIdBytes: Buffer;
  contractId: string;
};

export function toBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function fromBase64Url(value: string): Buffer {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  return Buffer.from(padded, "base64");
}

export function isPasskeySupported(): boolean {
  try {
    return Passkeys.isSupported();
  } catch {
    return false;
  }
}

export function getDefaultDeployerKeypair(): Keypair {
  return Keypair.fromRawEd25519Seed(Buffer.from(sha256(Buffer.from(DEFAULT_DEPLOYER_SEED, "utf8"))));
}

/** Deterministically derive a Soroban C... smart account address from a WebAuthn credential id. */
export function derivePasskeyContractId(keyIdBytes: Uint8Array, networkPassphrase: string): string {
  const deployerPublicKey = getDefaultDeployerKeypair().publicKey();
  const salt = Buffer.from(sha256(keyIdBytes));
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: stellarHash(Buffer.from(networkPassphrase, "utf8")),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({
          address: Address.fromString(deployerPublicKey).toScAddress(),
          salt,
        }),
      ),
    }),
  );
  return StrKey.encodeContract(stellarHash(preimage.toXDR()));
}

/** Validate that a 65-byte SEC-1 point is on the P-256 curve. */
export function assertValidP256Point(point: Uint8Array): Buffer {
  if (point.length !== 65 || point[0] !== 0x04) {
    throw new Error("Passkey public key must be 65-byte uncompressed P-256.");
  }
  p256.Point.fromBytes(point);
  return Buffer.from(point);
}

/** Extract the 65-byte uncompressed P-256 key from `response.publicKey` or COSE authData. */
export function extractP256PublicKey(response: {
  publicKey?: string;
  authenticatorData?: string;
  attestationObject?: string;
}): Buffer {
  if (response.publicKey) {
    const raw = fromBase64Url(response.publicKey);
    if (raw.length === 65 && raw[0] === 0x04) {
      return assertValidP256Point(raw);
    }
    if (raw.length === 91 && raw.subarray(0, 26).equals(P256_SPKI_PREFIX)) {
      return assertValidP256Point(raw.subarray(26));
    }
    // Generic SPKI BIT STRING scan for 0x03 0x42 0x00 0x04 ...
    for (let i = 0; i <= raw.length - 68; i++) {
      if (raw[i] === 0x03 && raw[i + 1] === 0x42 && raw[i + 2] === 0x00 && raw[i + 3] === 0x04) {
        return assertValidP256Point(raw.subarray(i + 3, i + 68));
      }
    }
  }

  // Fallback: parse COSE key from authenticatorData (rpIdHash[32] + flags[1] + signCount[4] + aaguid[16] + credIdLen[2] + credId + COSE)
  const authSource = response.authenticatorData ? fromBase64Url(response.authenticatorData) : null;
  if (authSource && authSource.length > 55 && (authSource[32] & 0x40) !== 0) {
    const credIdLen = authSource.readUInt16BE(53);
    const cose = authSource.subarray(55 + credIdLen);
    const point = extractP256FromCose(cose);
    if (point) return assertValidP256Point(point);
  }

  throw new Error("Could not extract P-256 public key from passkey registration.");
}

function extractP256FromCose(cose: Buffer): Buffer | null {
  // Minimal CBOR map scanner for COSE EC2 P-256: -2 => 32-byte x, -3 => 32-byte y
  let x: Buffer | null = null;
  let y: Buffer | null = null;
  for (let i = 0; i < cose.length - 34; i++) {
    // CBOR negative int -2 is 0x21, followed by byte string 32 (0x58 0x20)
    if (cose[i] === 0x21 && cose[i + 1] === 0x58 && cose[i + 2] === 0x20) {
      x = cose.subarray(i + 3, i + 35);
    }
    // CBOR negative int -3 is 0x22, followed by byte string 32 (0x58 0x20)
    if (cose[i] === 0x22 && cose[i + 1] === 0x58 && cose[i + 2] === 0x20) {
      y = cose.subarray(i + 3, i + 35);
    }
  }
  if (x && y && x.length === 32 && y.length === 32) {
    return Buffer.concat([Buffer.from([0x04]), x, y]);
  }
  return null;
}

/** Convert DER ECDSA signature into 64-byte compact low-S (r || s) for Soroban secp256r1. */
export function compactP256Signature(der: Uint8Array): Buffer {
  if (der.length < 8 || der[0] !== 0x30) throw new Error("Invalid DER signature.");
  let offset = 2;
  if (der[1] & 0x80) throw new Error("Long-form DER not supported.");
  if (der[offset] !== 0x02) throw new Error("Invalid DER r tag.");
  const rLen = der[offset + 1];
  const rBytes = der.slice(offset + 2, offset + 2 + rLen);
  offset += 2 + rLen;
  if (der[offset] !== 0x02) throw new Error("Invalid DER s tag.");
  const sLen = der[offset + 1];
  const sBytes = der.slice(offset + 2, offset + 2 + sLen);

  const r = bytesToBigInt(rBytes);
  let s = bytesToBigInt(sBytes);
  if (s > HALF_CURVE_ORDER) {
    s = SECP256R1_CURVE_ORDER - s;
  }
  return Buffer.concat([bigIntTo32Bytes(r), bigIntTo32Bytes(s)]);
}

function bytesToBigInt(bytes: Uint8Array): bigint {
  let result = 0n;
  for (const b of bytes) result = (result << 8n) | BigInt(b);
  return result;
}

function bigIntTo32Bytes(value: bigint): Buffer {
  const out = Buffer.alloc(32);
  let v = value;
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

export function getWalletContractSpec(contractId: string, networkPassphrase: string) {
  return new PasskeyClient({
    contractId,
    rpcUrl: "https://soroban-testnet.stellar.org",
    networkPassphrase,
  }).spec;
}

function canonicalScVal(value: xdr.ScVal): xdr.ScVal {
  if (value.type === "scvVec") {
    return value.vec ? xdr.ScVal.scvVec(value.vec.map(canonicalScVal)) : value;
  }
  if (value.type !== "scvMap") return value;
  const entries = value.map;
  if (!entries) return value;
  const sorted = entries
    .map((entry) => new xdr.ScMapEntry({ key: canonicalScVal(entry.key), val: canonicalScVal(entry.val) }))
    .sort((a, b) => {
      if (a.key.type === "scvSymbol" && b.key.type === "scvSymbol") {
        return Buffer.compare(Buffer.from(a.key.sym.toString(), "utf8"), Buffer.from(b.key.sym.toString(), "utf8"));
      }
      return Buffer.compare(Buffer.from(a.key.toXDR()), Buffer.from(b.key.toXDR()));
    });
  return xdr.ScVal.scvMap(sorted);
}

export function buildGenesisBindingChallenge(contractId: string, signer: Signer, networkPassphrase: string): Uint8Array {
  const payload = {
    domain: SECP256R1_GENESIS_DOMAIN,
    network_id: stellarHash(Buffer.from(networkPassphrase, "utf8")),
    contract: contractId,
    purpose: { tag: "Genesis" as const, values: undefined },
    signer,
  };
  const spec = getWalletContractSpec(contractId, networkPassphrase);
  const scVal = spec.nativeToScVal(
    payload,
    xdr.ScSpecTypeDef.scSpecTypeUdt(new xdr.ScSpecTypeUdt({ name: SECP256R1_BINDING_PAYLOAD_TYPE })),
  );
  return new Uint8Array(stellarHash(canonicalScVal(scVal).toXDR()));
}

export async function createPasskeyCredential(displayName: string, networkPassphrase: string): Promise<PasskeyCredential> {
  const userId = toBase64Url(getRandomBytes(16));
  const challenge = toBase64Url(getRandomBytes(32));
  const label = displayName.trim() || "MiniGo Wallet";

  const created = await Passkeys.create({
    rp: { id: PASSKEY_RP_ID, name: PASSKEY_RP_NAME },
    user: { id: userId, name: label, displayName: label },
    challenge,
    pubKeyCredParams: [{ alg: -7, type: "public-key" }],
    timeout: 60_000,
    attestation: "none",
    authenticatorSelection: {
      authenticatorAttachment: "platform",
      residentKey: "required",
      requireResidentKey: true,
      userVerification: "preferred",
    },
  });

  if (!created) {
    throw new Error("Passkey creation was cancelled.");
  }

  const keyIdBytes = fromBase64Url(created.rawId || created.id);
  const publicKey = extractP256PublicKey(created.response);
  const contractId = derivePasskeyContractId(keyIdBytes, networkPassphrase);

  return {
    keyIdBase64Url: toBase64Url(keyIdBytes),
    keyIdBytes,
    publicKey,
    contractId,
  };
}

export async function signChallengeWithPasskey(challengeBytes: Uint8Array, keyIdBase64Url?: string): Promise<{
  keyIdBytes: Buffer;
  keyIdBase64Url: string;
  sig: Secp256r1Signature;
}> {
  const assertion = await Passkeys.get({
    rpId: PASSKEY_RP_ID,
    challenge: toBase64Url(challengeBytes),
    timeout: 60_000,
    userVerification: "preferred",
    ...(keyIdBase64Url
      ? { allowCredentials: [{ id: keyIdBase64Url, type: "public-key", transports: ["internal"] }] }
      : {}),
  });

  if (!assertion) {
    throw new Error("Passkey prompt was cancelled.");
  }

  const keyIdBytes = fromBase64Url(assertion.rawId || assertion.id);
  const compact = compactP256Signature(fromBase64Url(assertion.response.signature));

  return {
    keyIdBytes,
    keyIdBase64Url: toBase64Url(keyIdBytes),
    sig: {
      authenticator_data: fromBase64Url(assertion.response.authenticatorData),
      client_data_json: fromBase64Url(assertion.response.clientDataJSON),
      signature: compact,
    },
  };
}

export async function connectExistingPasskey(networkPassphrase: string): Promise<ConnectedPasskey> {
  const challenge = getRandomBytes(32);
  const signed = await signChallengeWithPasskey(challenge);
  const contractId = derivePasskeyContractId(signed.keyIdBytes, networkPassphrase);
  return {
    keyIdBase64Url: signed.keyIdBase64Url,
    keyIdBytes: signed.keyIdBytes,
    contractId,
  };
}
