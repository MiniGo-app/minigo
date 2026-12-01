import { useRouter } from "expo-router";
import { FileText, KeyRound, ShieldCheck } from "lucide-react-native";
import { StyleSheet, View } from "react-native";
import { Row } from "@/components/Row";
import { Section } from "@/components/Section";
import { StackScreen } from "@/components/StackScreen";
import { Text } from "@/components/Text";
import { useTheme } from "@/theme/ThemeProvider";
import { shortAddress } from "@/wallet/stellar";
import { useWalletData } from "@/wallet/WalletProvider";

const dateLabel = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

export default function BackupSettingsScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const { backup, address } = useWalletData();

  return (
    <StackScreen title="Passkey & recovery">
      <View style={styles.body}>
        <View style={[styles.status, { backgroundColor: colors.panel, borderColor: colors.panelBorder }]}>
          <View style={[styles.statusIcon, { backgroundColor: colors.primary }]}>
            <ShieldCheck size={24} color={colors.onPrimary} strokeWidth={1.8} />
          </View>
          <Text weight="semibold" size={18} tracking={-0.02} style={styles.statusTitle}>
            Secured with Stellar Passkey
          </Text>
          <Text size={14} color={colors.muted} style={styles.statusBody}>
            {backup
              ? `Active since ${dateLabel(backup.at)}. Your C... smart account (${shortAddress(address, 6, 6)}) is protected by your device passkey.`
              : `Your C... smart account (${shortAddress(address, 6, 6)}) is protected by your device passkey.`}
          </Text>
        </View>
      </View>

      <Section
        title="Smart Account"
        footer="Your passkey is stored in your device keychain (Google Password Manager or iCloud Keychain). iCloud & Google Drive seed backups are disabled."
      >
        <Row icon={KeyRound} label="Smart account address" detail={shortAddress(address, 8, 8)} />
      </Section>

      <Section>
        <Row icon={FileText} label="How passkeys work" onPress={() => router.push("/settings/help")} />
      </Section>
    </StackScreen>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 20, gap: 16 },
  status: { borderRadius: 24, borderWidth: 1, padding: 20, alignItems: "center" },
  statusIcon: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  statusTitle: { marginTop: 14 },
  statusBody: { marginTop: 6, textAlign: "center", lineHeight: 20 },
});
