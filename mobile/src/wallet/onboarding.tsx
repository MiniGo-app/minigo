import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { NETWORK } from "@/stellar/network";
import { connectExistingPasskey, createPasskeyCredential, type PasskeyCredential } from "@/wallet/passkey";
import { ensurePasskeyContractDeployed, getContractPublicKey, isContractDeployed } from "@/wallet/sorobanAccount";
import type { BackupInfo, PasskeyInfo, Profile } from "./WalletProvider";

// Held in memory only. Nothing is saved until the PIN is set and the wallet is created.
export type Draft = {
  mode: "create" | "restore";
  address: string;
  passkey: PasskeyInfo | null;
  backup: BackupInfo | null;
  profile: Profile | null;
};

type OnboardingValue = {
  draft: Draft | null;
  startNew: () => Promise<Draft>;
  createPasskeyWallet: () => Promise<Draft>;
  restoreWithPasskey: () => Promise<Draft>;
  update: (change: Partial<Draft>) => void;
};

const OnboardingContext = createContext<OnboardingValue | null>(null);

export function OnboardingProvider({ children }: { children: ReactNode }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const pendingCredRef = useRef<PasskeyCredential | null>(null);

  const startNew = useCallback(async () => {
    pendingCredRef.current = null;
    const next: Draft = { mode: "create", address: "", passkey: null, backup: null, profile: null };
    setDraft(next);
    return next;
  }, []);

  const createPasskeyWallet = useCallback(async () => {
    const cred = pendingCredRef.current ?? (await createPasskeyCredential("MiniGo Wallet", NETWORK.networkPassphrase));
    pendingCredRef.current = cred;
    await ensurePasskeyContractDeployed({
      keyIdBytes: cred.keyIdBytes,
      publicKey: cred.publicKey,
      contractId: cred.contractId,
    });
    const next: Draft = {
      mode: "create",
      address: cred.contractId,
      passkey: {
        keyIdBase64Url: cred.keyIdBase64Url,
        publicKeyBase64: cred.publicKey.toString("base64"),
      },
      backup: { method: "passkey", at: new Date().toISOString(), live: true },
      profile: null,
    };
    setDraft(next);
    return next;
  }, []);

  const restoreWithPasskey = useCallback(async () => {
    const connected = await connectExistingPasskey(NETWORK.networkPassphrase);
    const deployed = await isContractDeployed(connected.contractId);
    if (!deployed) {
      throw new Error("No deployed MiniGo smart account found for this passkey on Stellar Testnet.");
    }
    const publicKey = await getContractPublicKey(connected.contractId);
    const next: Draft = {
      mode: "restore",
      address: connected.contractId,
      passkey: {
        keyIdBase64Url: connected.keyIdBase64Url,
        publicKeyBase64: publicKey.toString("base64"),
      },
      backup: { method: "passkey", at: new Date().toISOString(), live: true },
      profile: null,
    };
    setDraft(next);
    return next;
  }, []);

  const update = useCallback((change: Partial<Draft>) => {
    setDraft((current) => (current ? { ...current, ...change } : current));
  }, []);

  const value = useMemo(
    () => ({ draft, startNew, createPasskeyWallet, restoreWithPasskey, update }),
    [draft, startNew, createPasskeyWallet, restoreWithPasskey, update],
  );
  return <OnboardingContext.Provider value={value}>{children}</OnboardingContext.Provider>;
}

export function useOnboarding() {
  const value = useContext(OnboardingContext);
  if (!value) throw new Error("useOnboarding must be used inside OnboardingProvider");
  return value;
}
