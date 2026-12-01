import { useRouter } from "expo-router";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { Pressable, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AssistantIcon } from "@/components/AssistantIcon";
import { AssistantSheet, type AssistantMessage } from "@/components/AssistantSheet";
import { TAB_BAR_SPACE } from "@/components/PillTabBar";
import { getMiniApp, miniApps } from "@/data/miniApps";
import { useLaunchMiniApp } from "@/mini/OpenApps";
import { useOpenApps } from "@/mini/openAppsContext";
import { formatAmount, formatUsd, keyOf, USDC, usdValue, walletAssets } from "@/stellar/assets";
import { useXlmPrice } from "@/stellar/price";
import { useTheme } from "@/theme/ThemeProvider";
import { isValidAccountId } from "@/wallet/stellar";
import { useChain } from "@/wallet/WalletProvider";
import { askAssistant } from "./client";
import type { AssistantToolCall, MiniAppCatalogItem } from "./tools";

type AssistantValue = {
  open: () => void;
  close: () => void;
};

const AssistantContext = createContext<AssistantValue | null>(null);

const CATALOG: MiniAppCatalogItem[] = miniApps.map((app) => ({
  id: app.id,
  name: app.name,
  shortName: app.shortName,
  detail: app.detail,
  category: app.category,
  tags: app.tags,
}));

export function AssistantProvider({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const chain = useChain();
  const price = useXlmPrice();
  const { openCatalog } = useLaunchMiniApp();
  const { apps, activeId, minimize, dispatchToActiveApp } = useOpenApps();

  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);

  const activeApp = useMemo(() => (activeId ? apps.find((item) => item.id === activeId) ?? null : null), [activeId, apps]);

  const executeTool = useCallback(
    (call: AssistantToolCall): { extraText?: string; actionLabel?: string; closeSheet?: boolean } => {
      switch (call.name) {
        case "open_mini_app": {
          const app = getMiniApp(call.args.appId);
          if (!app) return { extraText: `I couldn't find a mini-app named "${call.args.appId}".` };
          openCatalog(app.id);
          return { actionLabel: `Opened ${app.name}`, closeSheet: true };
        }
        case "list_mini_apps": {
          const items = miniApps.filter((app) => {
            if (call.args.category && app.category.toLowerCase() !== call.args.category.toLowerCase()) return false;
            if (call.args.query) {
              const q = call.args.query.toLowerCase();
              return app.name.toLowerCase().includes(q) || app.detail.toLowerCase().includes(q) || app.tags.some((t) => t.includes(q));
            }
            return true;
          });
          if (items.length === 0) return { extraText: "No matching mini-apps found." };
          return { extraText: items.map((item) => `• ${item.name}: ${item.detail}`).join("\n") };
        }
        case "get_balances": {
          const assets = walletAssets(chain.account);
          const total = assets.reduce((sum, item) => sum + (usdValue(item, price) ?? 0), 0);
          const lines = assets.map((item) => `• ${formatAmount(item.code, item.balance)}`);
          return {
            extraText: `${lines.join("\n")}\nTotal: ${formatUsd(total)}`,
            actionLabel: "Balances",
          };
        }
        case "prepare_payment": {
          const to = call.args.to.trim();
          const amount = call.args.amount.trim();
          if (!isValidAccountId(to)) {
            return { extraText: "That doesn't look like a valid Stellar G... address." };
          }
          const assetCode = (call.args.asset || "USDC").toUpperCase();
          const assetKey = assetCode === "XLM" ? "XLM" : keyOf(USDC);
          if (activeId) minimize();
          router.push({
            pathname: "/send/review",
            params: { to, asset: assetKey, amount, ...(call.args.memo ? { memo: call.args.memo } : {}) },
          });
          return { actionLabel: `Review ${amount} ${assetCode}`, closeSheet: true };
        }
        case "run_mini_app_action": {
          const ok = dispatchToActiveApp(call.args.action, call.args.params);
          if (!ok) return { extraText: "Open a mini-app first so I can interact with it." };
          return { actionLabel: `Ran ${call.args.action}`, closeSheet: true };
        }
        case "navigate": {
          if (activeId) minimize();
          const routes: Record<typeof call.args.screen, string> = {
            home: "/",
            send: "/send",
            apps: "/apps",
            receive: "/receive",
            scan: "/scan",
            activity: "/activity",
            settings: "/settings/profile",
          };
          router.push(routes[call.args.screen] as never);
          return { actionLabel: `Opened ${call.args.screen}`, closeSheet: true };
        }
      }
    },
    [activeId, chain.account, dispatchToActiveApp, minimize, openCatalog, price, router],
  );

  const send = useCallback(
    async (text: string) => {
      const userMsg: AssistantMessage = { id: `${Date.now()}-u`, role: "user", text };
      setMessages((prev) => [...prev, userMsg]);
      setBusy(true);

      try {
        const res = await askAssistant({
          message: text,
          history: messages.map((m) => ({ role: m.role, text: m.text })),
          activeAppId: activeApp?.catalog?.id ?? activeId,
          catalog: CATALOG,
        });

        let replyText = res.reply;
        let actionLabel: string | undefined;
        let shouldClose = false;

        for (const call of res.toolCalls) {
          const outcome = executeTool(call);
          if (outcome.extraText) replyText = `${replyText}\n\n${outcome.extraText}`;
          if (outcome.actionLabel) actionLabel = outcome.actionLabel;
          if (outcome.closeSheet) shouldClose = true;
        }

        setMessages((prev) => [
          ...prev,
          { id: `${Date.now()}-a`, role: "assistant", text: replyText, actionLabel },
        ]);

        if (shouldClose) {
          setTimeout(() => setVisible(false), 350);
        }
      } finally {
        setBusy(false);
      }
    },
    [activeApp?.catalog?.id, activeId, executeTool, messages],
  );

  const value = useMemo(() => ({ open: () => setVisible(true), close: () => setVisible(false) }), []);

  return (
    <AssistantContext.Provider value={value}>
      {children}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open MiniGo Assistant"
        onPress={() => setVisible(true)}
        style={({ pressed }) => [
          styles.fab,
          {
            bottom: activeId ? Math.max(insets.bottom, 16) + 12 : TAB_BAR_SPACE + 8,
            backgroundColor: colors.primary,
            shadowColor: colors.navShadow,
          },
          pressed && styles.pressed,
        ]}
      >
        <AssistantIcon size={20} color={colors.onPrimary} strokeWidth={2.2} />
      </Pressable>
      <AssistantSheet
        visible={visible}
        onClose={() => setVisible(false)}
        messages={messages}
        busy={busy}
        activeAppName={activeApp?.name ?? null}
        onSend={send}
      />
    </AssistantContext.Provider>
  );
}

export function useAssistant() {
  const value = useContext(AssistantContext);
  if (!value) throw new Error("useAssistant must be used inside AssistantProvider");
  return value;
}

const styles = StyleSheet.create({
  fab: {
    position: "absolute",
    right: 20,
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  pressed: { opacity: 0.85, transform: [{ scale: 0.96 }] },
});
