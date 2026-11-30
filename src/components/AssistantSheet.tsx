import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import { ArrowUp, Mic, MicOff, Sparkles, X } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { useTheme } from "@/theme/ThemeProvider";

export type AssistantMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  actionLabel?: string;
};

type AssistantSheetProps = {
  visible: boolean;
  onClose: () => void;
  messages: AssistantMessage[];
  busy: boolean;
  activeAppName: string | null;
  onSend: (text: string) => void;
};

const DEFAULT_SUGGESTIONS = ["Check my balance", "Open TabSplit", "Open StarMines"];

export function AssistantSheet({ visible, onClose, messages, busy, activeAppName, onSend }: AssistantSheetProps) {
  const { colors } = useTheme();
  const [input, setInput] = useState("");
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);

  useSpeechRecognitionEvent("result", (event) => {
    const transcript = event.results[0]?.transcript;
    if (!transcript) return;
    setInput(transcript);
    if (event.isFinal) {
      setListening(false);
      onSend(transcript);
      setInput("");
    }
  });

  useSpeechRecognitionEvent("end", () => {
    setListening(false);
  });

  useSpeechRecognitionEvent("error", (event) => {
    setListening(false);
    if (event.error !== "aborted" && event.error !== "no-speech") {
      setVoiceError("Voice input unavailable on this build. Type below instead.");
    }
  });

  const stopListening = useCallback(() => {
    try {
      ExpoSpeechRecognitionModule.stop();
    } catch {
      // Ignore if native module isn't linked.
    }
    setListening(false);
  }, []);

  const handleClose = useCallback(() => {
    if (listening) stopListening();
    onClose();
  }, [listening, onClose, stopListening]);

  useEffect(() => {
    if (messages.length > 0) {
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 40);
    }
  }, [messages.length]);

  const toggleVoice = useCallback(async () => {
    setVoiceError(null);
    if (listening) {
      try {
        ExpoSpeechRecognitionModule.stop();
      } catch {
        // Ignore.
      }
      setListening(false);
      return;
    }

    try {
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!perm.granted) {
        setVoiceError("Microphone permission is required for voice commands.");
        return;
      }
      setListening(true);
      ExpoSpeechRecognitionModule.start({
        lang: "en-US",
        interimResults: true,
        continuous: false,
      });
    } catch {
      setListening(false);
      setVoiceError("Voice recognition requires a native dev build. You can type commands below.");
    }
  }, [listening]);

  const submit = () => {
    const trimmed = input.trim();
    if (!trimmed || busy) return;
    setInput("");
    onSend(trimmed);
  };

  const suggestions = activeAppName
    ? [`Tap Play in ${activeAppName}`, "Check my balance", "Open TabSplit"]
    : DEFAULT_SUGGESTIONS;

  return (
    <Sheet visible={visible} onClose={handleClose} tall>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.flex}>
        <View style={styles.header}>
          <View style={styles.titleRow}>
            <View style={[styles.iconBadge, { backgroundColor: colors.soft, borderColor: colors.line }]}>
              <Sparkles size={16} color={colors.ink} strokeWidth={2} />
            </View>
            <View>
              <Text weight="semibold" size={16}>
                MiniGo Assistant
              </Text>
              <Text size={12} color={colors.muted}>
                {activeAppName ? `Connected to ${activeAppName}` : "Voice & text · Apps & payments"}
              </Text>
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close assistant"
            onPress={handleClose}
            hitSlop={10}
            style={[styles.closeBtn, { backgroundColor: colors.chip }]}
          >
            <X size={16} color={colors.ink} strokeWidth={2} />
          </Pressable>
        </View>

        <ScrollView ref={scrollRef} style={styles.messages} contentContainerStyle={styles.messagesContent} keyboardShouldPersistTaps="handled">
          {messages.length === 0 ? (
            <View style={styles.empty}>
              <Text size={14} color={colors.muted} style={styles.emptyText}>
                Ask me to open a mini-app, check your balances, prepare a payment, or interact with the open mini-app.
              </Text>
              <View style={styles.chips}>
                {suggestions.map((item) => (
                  <Pressable
                    key={item}
                    onPress={() => onSend(item)}
                    style={({ pressed }) => [styles.chip, { backgroundColor: colors.soft, borderColor: colors.line }, pressed && styles.pressed]}
                  >
                    <Text size={13} weight="medium">
                      {item}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : (
            messages.map((msg) => (
              <View
                key={msg.id}
                style={[
                  styles.bubble,
                  msg.role === "user"
                    ? [styles.userBubble, { backgroundColor: colors.primary }]
                    : [styles.botBubble, { backgroundColor: colors.list, borderColor: colors.line }],
                ]}
              >
                <Text size={14} color={msg.role === "user" ? colors.onPrimary : colors.ink}>
                  {msg.text}
                </Text>
                {msg.actionLabel && (
                  <Text size={11.5} weight="medium" color={msg.role === "user" ? colors.onPrimary : colors.muted} style={styles.actionTag}>
                    {msg.actionLabel}
                  </Text>
                )}
              </View>
            ))
          )}
          {busy && (
            <View style={[styles.bubble, styles.botBubble, { backgroundColor: colors.list, borderColor: colors.line }]}>
              <ActivityIndicator size="small" color={colors.muted} />
            </View>
          )}
        </ScrollView>

        {voiceError && (
          <Text size={12} color={colors.danger} style={styles.voiceError}>
            {voiceError}
          </Text>
        )}

        <View style={[styles.composer, { backgroundColor: colors.list, borderColor: colors.line }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={listening ? "Stop listening" : "Start voice input"}
            onPress={toggleVoice}
            style={({ pressed }) => [
              styles.micBtn,
              { backgroundColor: listening ? colors.danger : colors.chip },
              pressed && styles.pressed,
            ]}
          >
            {listening ? <MicOff size={18} color="#FFFFFF" strokeWidth={2} /> : <Mic size={18} color={colors.ink} strokeWidth={2} />}
          </Pressable>
          <TextInput
            value={input}
            onChangeText={setInput}
            onSubmitEditing={submit}
            placeholder={listening ? "Listening…" : "Ask MiniGo…"}
            placeholderTextColor={colors.muted}
            returnKeyType="send"
            style={[styles.input, { color: colors.ink }]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send"
            onPress={submit}
            disabled={!input.trim() || busy}
            style={({ pressed }) => [
              styles.sendBtn,
              { backgroundColor: input.trim() && !busy ? colors.primary : colors.chip },
              pressed && styles.pressed,
            ]}
          >
            <ArrowUp size={18} color={input.trim() && !busy ? colors.onPrimary : colors.muted} strokeWidth={2.2} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 8 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  iconBadge: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  closeBtn: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  messages: { flex: 1, marginTop: 6 },
  messagesContent: { gap: 10, paddingVertical: 10 },
  empty: { paddingVertical: 16, gap: 14 },
  emptyText: { lineHeight: 20 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  bubble: { maxWidth: "84%", borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10 },
  userBubble: { alignSelf: "flex-end" },
  botBubble: { alignSelf: "flex-start", borderWidth: 1 },
  actionTag: { marginTop: 4 },
  voiceError: { marginBottom: 6 },
  composer: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 999, borderWidth: 1, padding: 6, marginTop: 6 },
  micBtn: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  input: { flex: 1, fontSize: 15, paddingVertical: 6, paddingHorizontal: 4 },
  sendBtn: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.7 },
});
