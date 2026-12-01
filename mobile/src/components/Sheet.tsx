import { useEffect, useState, type ReactNode } from "react";
import { Keyboard, Modal, Platform, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/theme/ThemeProvider";

type SheetProps = {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
  tall?: boolean;
  keyboardAware?: boolean;
};

// Bottom sheet over a dimmed backdrop; tapping the backdrop or the system back closes it.
export function Sheet({ visible, onClose, children, tall, keyboardAware }: SheetProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    if (!keyboardAware || !visible) {
      setKeyboardHeight(0);
      return;
    }
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const showSub = Keyboard.addListener(showEvent, (e) => {
      setKeyboardHeight(e.endCoordinates?.height ?? 0);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [keyboardAware, visible]);

  const activeKeyboardOffset = keyboardAware ? keyboardHeight : 0;
  const maxTallHeight = Math.max(260, windowHeight - activeKeyboardOffset - insets.top - 12);
  const tallHeight = tall ? Math.min(windowHeight * 0.88, maxTallHeight) : undefined;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.root, activeKeyboardOffset > 0 && { paddingBottom: activeKeyboardOffset }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          onPress={onClose}
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]}
        />
        <View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            tall && styles.tall,
            tallHeight !== undefined && { height: tallHeight },
            {
              backgroundColor: colors.bg,
              borderColor: colors.line,
              paddingBottom: activeKeyboardOffset > 0 ? 12 : Math.max(insets.bottom, 20),
            },
          ]}
        >
          <View style={[styles.grabber, { backgroundColor: colors.line }]} />
          {children}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end", alignItems: "center" },
  sheet: {
    width: "100%",
    maxWidth: 480,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  tall: { height: "88%" },
  grabber: { alignSelf: "center", width: 36, height: 4, borderRadius: 2, marginBottom: 8 },
});
