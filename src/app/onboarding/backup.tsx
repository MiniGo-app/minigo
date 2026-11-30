import { Redirect, useRouter } from "expo-router";
import { KeyRound, ShieldCheck, Sparkles, type LucideIcon } from "lucide-react-native";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Button } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { StackScreen } from "@/components/StackScreen";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { useTheme } from "@/theme/ThemeProvider";
import { useOnboarding } from "@/wallet/onboarding";

export default function PasskeySetupScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { draft, createPasskeyWallet } = useOnboarding();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!draft) return <Redirect href="/onboarding" />;

  const points: { icon: LucideIcon; title: string; body: string }[] = [
    {
      icon: KeyRound,
      title: "Stellar Passkey Smart Account",
      body: "Creates a C... Soroban smart account secured by your device passkey — no 12-word phrase to write down.",
    },
    {
      icon: ShieldCheck,
      title: "Synced by your device",
      body: "Your passkey syncs with your device keychain (Google Password Manager or iCloud Keychain) so you can sign in on a new phone.",
    },
    {
      icon: Sparkles,
      title: "Gas-free setup",
      body: "MiniGo sponsors your Stellar Testnet smart account deployment automatically.",
    },
  ];

  const createPasskey = async () => {
    setSaving(true);
    setError(null);
    try {
      await createPasskeyWallet();
      toast("Passkey smart account created");
      router.push("/onboarding/details");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't create passkey. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <StackScreen
      footer={
        <Button
          label={saving ? "Creating Passkey & Account…" : "Create Passkey"}
          icon={KeyRound}
          onPress={createPasskey}
          loading={saving}
        />
      }
    >
      <View style={styles.body}>
        <Text size={13} weight="medium" color={colors.muted}>
          Step 1 of 3
        </Text>
        <Text weight="semibold" size={28} tracking={-0.03} style={styles.title} accessibilityRole="header">
          Create your Passkey
        </Text>
        <Text size={15} color={colors.muted} style={styles.lead}>
          Your Stellar smart account is protected by your device passkey instead of a seed phrase or cloud file.
        </Text>

        <View style={[styles.card, { backgroundColor: colors.panel, borderColor: colors.panelBorder }]}>
          {points.map(({ icon: Icon, title, body }, index) => (
            <View key={title} style={[styles.point, index > 0 && { borderTopColor: colors.line, borderTopWidth: StyleSheet.hairlineWidth }]}>
              <View style={[styles.pointIcon, { backgroundColor: colors.bg, borderColor: colors.line }]}>
                <Icon size={18} color={colors.ink} strokeWidth={1.8} />
              </View>
              <View style={styles.pointText}>
                <Text weight="semibold">{title}</Text>
                <Text size={13} color={colors.muted} style={styles.pointBody}>
                  {body}
                </Text>
              </View>
            </View>
          ))}
        </View>
        {error && (
          <View style={styles.error}>
            <Notice icon={KeyRound} tone="warning">
              {error}
            </Notice>
          </View>
        )}
      </View>
    </StackScreen>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 20 },
  title: { marginTop: 8, lineHeight: 34 },
  lead: { marginTop: 10, lineHeight: 22 },
  card: { marginTop: 28, borderRadius: 24, borderWidth: 1, paddingHorizontal: 18 },
  point: { flexDirection: "row", gap: 14, paddingVertical: 18 },
  pointIcon: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  pointText: { flex: 1 },
  pointBody: { marginTop: 3, lineHeight: 19 },
  error: { marginTop: 16 },
});
