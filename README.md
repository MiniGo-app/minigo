# MiniGo Backend API (Next.js)

Vercel-ready Next.js App Router backend for MiniGo:
1. **AI Action Interpretation (`POST /assistant` or `/api/assistant`):** Proxies chat + mini-app catalog context to Gemini (`gemini-2.5-flash`) with tool calling, keeping `GEMINI_API_KEY` off the mobile app.
2. **Soroban Gas Sponsorship & Relayer (`POST /relayer/prepare`, `POST /relayer/submit`, `POST /relayer/faucet`):** Sponsors XLM transaction fees for `C...` Passkey Smart Accounts on Stellar Testnet so users never need a classic `G...` account.

## Deploy to Vercel

1. Import `minigo-assistant-api` on Vercel (Framework Preset: **Next.js**).
2. Add Environment Variables in Vercel:
   - `GEMINI_API_KEY`: Your Google Gemini API key
   - `SPONSOR_SECRET`: *(Optional on Testnet)* Stellar `S...` secret key for the gas sponsor; if omitted on Testnet, an auto-funded Friendbot sponsor is used.
3. Point the mobile app to your Vercel URL via `EXPO_PUBLIC_BACKEND_URL=https://your-app.vercel.app`.

## Run locally

```bash
npm install
GEMINI_API_KEY=your_key npm run dev
```
