import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import { ArrowUp, Check, Mic, MicOff, X } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Keyboard, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { AssistantIcon } from "@/components/AssistantIcon";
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

type ParsedReply = {
  intro: string[];
  items: { title: string; detail?: string }[];
  footer: string[];
};

const DEFAULT_SUGGESTIONS = ["Check my balance", "Open TabSplit", "Open StarMines"];

function parseAssistantReply(text: string): ParsedReply {
  const lines = text.split("\n");
  const intro: string[] = [];
  const items: { title: string; detail?: string }[] = [];
  const footer: string[] = [];
  let seenBullet = false;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    if (line.startsWith("• ") || line.startsWith("- ")) {
      seenBullet = true;
      const body = line.slice(2).trim();
      const colonIdx = body.indexOf(": ");
      if (colonIdx > 0 && colonIdx < 36) {
        items.push({
          title: body.slice(0, colonIdx).trim(),
          detail: body.slice(colonIdx + 2).trim(),
        });
      } else {
        items.push({ title: body });
      }
      continue;
    }

    if (seenBullet) {
      footer.push(line);
    } else {
      intro.push(line);
    }
  }

  return { intro, items, footer };
}

function AssistantResponseCard({ msg }: { msg: AssistantMessage }) {
  const { colors } = useTheme();
  const parsed = useMemo(() => parseAssistantReply(msg.text), [msg.text]);
  const hasStructuredItems = parsed.items.length > 0;

  return (
    <View style={[styles.assistantCard, { backgroundColor: colors.list, borderColor: colors.line }]}>
      <View style={styles.assistantMeta}>
        <View style={styles.assistantBrand}>
          <View style={[styles.miniSparkle, { backgroundColor: colors.soft }]}>
            <AssistantIcon size={12} color={colors.ink} strokeWidth={2.2} />
          </View>
          <Text size={12} weight="medium" color={colors.muted}>
            MiniGo
          </Text>
        </View>
        {msg.actionLabel && (
          <View style={[styles.actionPill, { backgroundColor: colors.successSoft }]}>
            <Check size={11} color={colors.success} strokeWidth={2.5} />
            <Text size={11} weight="semibold" color={colors.success}>
              {msg.actionLabel}
            </Text>
          </View>
        )}
      </View>

      {parsed.intro.length > 0 && (
        <Text size={14.5} color={colors.ink} style={styles.assistantBody}>
          {parsed.intro.join("\n\n")}
        </Text>
      )}

      {hasStructuredItems && (
        <View style={[styles.structuredList, { backgroundColor: colors.frame, borderColor: colors.line }]}>
          {parsed.items.map((item, idx) => (
            <View
              key={`${msg.id}-item-${idx}`}
              style={[
                styles.structuredRow,
                idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
              ]}
            >
              {item.detail ? (
                <View style={styles.structuredStack}>
                  <Text size={14} weight="semibold" color={colors.ink}>
                    {item.title}
                  </Text>
                  <Text size={13} color={colors.muted} style={styles.structuredDetail}>
                    {item.detail}
                  </Text>
                </View>
              ) : (
                <View style={styles.structuredInline}>
                  <View style={[styles.bulletDot, { backgroundColor: colors.muted }]} />
                  <Text size={14} weight="medium" color={colors.ink} style={styles.flex}>
                    {item.title}
                  </Text>
                </View>
              )}
            </View>
          ))}

          {parsed.footer.length > 0 && (
            <View
              style={[
                styles.structuredFooter,
                { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, backgroundColor: colors.soft },
              ]}
            >
              <Text size={13.5} weight="semibold" color={colors.ink}>
                {parsed.footer.join(" · ")}
              </Text>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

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
    Keyboard.dismiss();
    onClose();
  }, [listening, onClose, stopListening]);

  const scrollToBottom = useCallback(() => {
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);
  }, []);

  useEffect(() => {
    if (messages.length > 0 || busy) {
      scrollToBottom();
    }
  }, [messages.length, busy, scrollToBottom]);

  useEffect(() => {
    if (!visible) return;
    const event = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const sub = Keyboard.addListener(event, scrollToBottom);
    return () => sub.remove();
  }, [visible, scrollToBottom]);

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
    <Sheet visible={visible} onClose={handleClose} tall keyboardAware>
      <View style={styles.flex}>
        <View style={[styles.header, { borderBottomColor: colors.hair }]}>
          <View style={styles.titleRow}>
            <View style={[styles.iconBadge, { backgroundColor: colors.soft, borderColor: colors.line }]}>
              <AssistantIcon size={17} color={colors.ink} strokeWidth={2.2} />
            </View>
            <View>
              <Text weight="semibold" size={16}>
                MiniGo Assistant
              </Text>
              <View style={styles.subtitleRow}>
                {activeAppName && <View style={[styles.statusDot, { backgroundColor: colors.success }]} />}
                <Text size={12} color={colors.muted}>
                  {activeAppName ? `Connected to ${activeAppName}` : "Voice & text · Apps & payments"}
                </Text>
              </View>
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

        <ScrollView
          ref={scrollRef}
          style={styles.messages}
          contentContainerStyle={[styles.messagesContent, messages.length === 0 && styles.messagesEmptyContent]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {messages.length === 0 ? (
            <View style={styles.empty}>
              <View style={[styles.emptyHeroBadge, { backgroundColor: colors.soft, borderColor: colors.line }]}>
                <AssistantIcon size={22} color={colors.ink} strokeWidth={2} />
              </View>
              <Text weight="semibold" size={18} style={styles.emptyTitle}>
                How can I help?
              </Text>
              <Text size={13.5} color={colors.muted} style={styles.emptyText}>
                Open mini-apps, check your Stellar balances, prepare payments, or run in-app actions.
              </Text>
              <View style={styles.chips}>
                {suggestions.map((item) => (
                  <Pressable
                    key={item}
                    onPress={() => onSend(item)}
                    style={({ pressed }) => [
                      styles.chip,
                      { backgroundColor: colors.list, borderColor: colors.line },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text size={13.5} weight="medium" color={colors.ink}>
                      {item}
                    </Text>
                    <ArrowUp size={14} color={colors.muted} style={styles.chipArrow} />
                  </Pressable>
                ))}
              </View>
            </View>
          ) : (
            messages.map((msg) =>
              msg.role === "user" ? (
                <View key={msg.id} style={[styles.userBubble, { backgroundColor: colors.primary }]}>
                  <Text size={14.5} color={colors.onPrimary} style={styles.userText}>
                    {msg.text}
                  </Text>
                </View>
              ) : (
                <AssistantResponseCard key={msg.id} msg={msg} />
              ),
            )
          )}
          {busy && (
            <View style={[styles.thinkingCard, { backgroundColor: colors.list, borderColor: colors.line }]}>
              <ActivityIndicator size="small" color={colors.muted} />
              <Text size={13} color={colors.muted}>
                Thinking…
              </Text>
            </View>
          )}
        </ScrollView>

        {voiceError && (
          <Text size={12} color={colors.danger} style={styles.voiceError}>
            {voiceError}
          </Text>
        )}

        <View style={[styles.composerWrap, { borderTopColor: colors.hair }]}>
          <View style={[styles.composer, { backgroundColor: colors.soft, borderColor: colors.line }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={listening ? "Stop listening" : "Start voice input"}
              onPress={toggleVoice}
              style={({ pressed }) => [
                styles.micBtn,
                { backgroundColor: listening ? colors.danger : colors.list },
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
              multiline
              maxLength={500}
              blurOnSubmit={false}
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
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  subtitleRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 1 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  iconBadge: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  closeBtn: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  messages: { flex: 1 },
  messagesContent: { gap: 12, paddingVertical: 14 },
  messagesEmptyContent: { flexGrow: 1, justifyContent: "center" },
  empty: { alignItems: "center", paddingVertical: 12, paddingHorizontal: 8 },
  emptyHeroBadge: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  emptyTitle: { marginBottom: 6, textAlign: "center" },
  emptyText: { lineHeight: 20, textAlign: "center", maxWidth: 280, marginBottom: 18 },
  chips: { width: "100%", gap: 8 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  chipArrow: { transform: [{ rotate: "45deg" }] },
  userBubble: {
    alignSelf: "flex-end",
    maxWidth: "82%",
    borderRadius: 20,
    borderBottomRightRadius: 6,
    paddingHorizontal: 15,
    paddingVertical: 10,
  },
  userText: { lineHeight: 20 },
  assistantCard: {
    alignSelf: "stretch",
    borderRadius: 20,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  assistantMeta: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  assistantBrand: { flexDirection: "row", alignItems: "center", gap: 6 },
  miniSparkle: { width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  actionPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  assistantBody: { lineHeight: 21 },
  structuredList: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  structuredRow: { paddingHorizontal: 12, paddingVertical: 10 },
  structuredStack: { gap: 2 },
  structuredDetail: { lineHeight: 18 },
  structuredInline: { flexDirection: "row", alignItems: "center", gap: 8 },
  bulletDot: { width: 5, height: 5, borderRadius: 2.5 },
  structuredFooter: { paddingHorizontal: 12, paddingVertical: 9 },
  thinkingCard: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  voiceError: { marginBottom: 6, paddingHorizontal: 4 },
  composerWrap: { paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: 8, borderRadius: 24, borderWidth: 1, padding: 6 },
  micBtn: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  input: { flex: 1, fontSize: 15, lineHeight: 20, paddingVertical: 8, paddingHorizontal: 4, maxHeight: 96 },
  sendBtn: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.72 },
});
