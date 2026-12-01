import type { ReactNode } from "react";

export const metadata = {
  title: "MiniGo Backend API",
  description: "AI action interpretation & Soroban passkey gas sponsorship",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 40, color: "#111" }}>{children}</body>
    </html>
  );
}
