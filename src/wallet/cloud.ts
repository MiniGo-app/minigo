import type { BackupFile } from "@/wallet/backup";

// Cloud backup (iCloud / Google Drive) is disabled in favor of Stellar Passkeys (C... smart accounts).
export type CloudProviderId = "passkey";

export type CloudAdapter = {
  live: boolean;
  save: (file: BackupFile) => Promise<void>;
  load: () => Promise<BackupFile | null>;
  remove: () => Promise<void>;
};

export const cloudProvider: { id: CloudProviderId; name: string } = {
  id: "passkey",
  name: "Passkey",
};

export const cloud = {
  live: false,
  save: async (_file: BackupFile): Promise<void> => {},
  load: async (): Promise<BackupFile | null> => null,
  remove: async (): Promise<void> => {},
};
