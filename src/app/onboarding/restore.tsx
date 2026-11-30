import { useRouter } from "expo-router";
import { ChevronRight, KeyRound } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Notice } from "@/components/Notice";
import { StackScreen } from "@/components/StackScreen";
import { Text } from "@/components/Text";
import { useTheme } from "@/theme/ThemeProvider";
import { useOnboarding } from "@/wallet/onboarding";

export default function RestoreScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const { restoreWithPasskey } = useOnboarding();
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const fromPasskey = async () => {
    setChecking(true);
    setProblem(null);
    try {
      await restoreWithPasskey();
      router.push("/onboarding/details");
    } catch (caught) {
      setProblem(
        caught instanceof Error
          ? caught.message
          : "Couldn't sign in with that passkey. Check your connection and try again.",
      );
    } finally {
      setChecking(false);
    }
  };

  return (
    <StackScreen>
      <View style={styles.body}>
        <Text weight="semibold" size={28} tracking={-0.03} style={styles.title} accessibilityRole="header">
          Sign in with Passkey
        </Text>
        <Text size={15} color={colors.muted} style={styles.lead}>
          Restore your C... Stellar smart account using the passkey saved on your device.
        </Text>
        <View style={styles.options}>
          <Pressable
            accessibilityRole="button"
            onPress={fromPasskey}
            disabled={checking}
            style={({ pressed }) => [styles.option, { borderColor: colors.line, backgroundColor: colors.list }, pressed && styles.pressed]}
          >
            <View style={[styles.optionIcon, { backgroundColor: colors.chip }]}>
              <KeyRound size={20} color={colors.ink} strokeWidth={1.8} />
            </View>
            <View style={styles.optionText}>
              <Text weight="semibold">Use saved Passkey</Text>
              <Text size={13} color={colors.muted} style={styles.optionBody}>
                Select your MiniGo passkey to reconnect your C... wallet
              </Text>
            </View>
            {checking ? <ActivityIndicator color={colors.muted} /> : <ChevronRight size={18} color={colors.muted} strokeWidth={2} />}
          </Pressable>
        </View>
        {problem && (
          <Notice icon={KeyRound} tone="warning">
            {problem}
          </Notice>
        )}
      </View>
    </StackScreen>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 20 },
  title: { marginTop: 8, lineHeight: 34 },
  lead: { marginTop: 10, lineHeight: 22 },
  options: { marginTop: 28, marginBottom: 16, gap: 10 },
  option: { flexDirection: "row", alignItems: "center", gap: 14, borderRadius: 20, borderWidth: 1, padding: 16 },
  pressed: { opacity: 0.7 },
  optionIcon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  optionText: { flex: 1 },
  optionBody: { marginTop: 2 },
});
