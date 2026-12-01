# MiniGo

**Every Stellar app, in one place.**

MiniGo is a mobile super-wallet and distribution layer for Stellar. Users discover lending, swaps and payments in one home with 1-tap passkey smart accounts and a voice/text AI assistant, while Stellar builders reach a shared audience without rebuilding user acquisition from scratch.

* **Website & Android APK:** [minigo.app](https://minigo.app) (`minigo.app/minigo.apk`)
* **Backend & Gas Relayer API:** [api.minigo.app](https://api.minigo.app)
* **Pitch Deck:** [minigo.app/pitch](https://minigo.app/pitch/) ([PDF](https://minigo.app/MiniGo-Stellar-Pitch.pdf))

---

## Repository Structure

| Path | Package | Description |
| :--- | :--- | :--- |
| [`apps/mobile`](./apps/mobile) | Expo / React Native | Mobile super-wallet with passkey `C...` smart accounts, hardened SEP-43/Freighter WebView host, live protocol integrations (`Blend`, `Aquarius`) and AI assistant |
| [`apps/api`](./apps/api) | Next.js 15 App Router | Gas-sponsoring Soroban relayer (`/relayer/prepare`, `/relayer/submit`, `/relayer/faucet`) and 3-tier AI intent cascade (`Gemini` -> `Groq` -> `OpenRouter`) |
| [`apps/web`](./apps/web) | Vite + React | Landing page (`minigo.app`), `.well-known` WebAuthn/App Links verification and hosted pitch deck |
| [`packages/wallet-sdk`](./packages/wallet-sdk) | TypeScript SDK | SEP-43 `window.mini` provider, `@stellar/freighter-api` shim, `MiniGoModule` for `Stellar-Wallets-Kit` and security test suite |
| [`contracts`](./contracts) | Rust / Soroban | Custom `SmartWallet` (`CustomAccountInterface::__check_auth` with on-chain P-256 WebAuthn verification) and deterministic `SmartWalletFactory` |

---

## Deployed Contracts (Stellar Testnet)

| Artifact | Value |
| :--- | :--- |
| `SmartWalletFactory` | `CBRE4Q5SLAR5IFGVK2HQUDMO5VTMPMNJ73QNLEHDYG66UGRGXERGGMLC` |
| `SmartWallet` WASM Hash | `46d49e022093e73bd63682782b18fd035ee9e5aba1d71ed08293b432dabdfdd4` |
| Relayer Sponsor | `GCDSXA2YXLN72EJQHLZUDABWCOABGTBTC7ZI76MGIQ37HYVNXDOSKGEA` |

---

## Quickstart

```bash
# Run Soroban contract unit tests
cargo test --manifest-path contracts/Cargo.toml

# Run Wallet SDK tests
npm --workspace=packages/wallet-sdk test

# Start the backend API (port 3000)
npm --workspace=apps/api run dev

# Start the landing page
npm --workspace=apps/web run dev

# Start Expo Metro for mobile
npm --workspace=apps/mobile run start
```
