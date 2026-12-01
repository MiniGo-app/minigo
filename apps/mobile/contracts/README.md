# MiniGo Soroban Passkey Contracts

Soroban smart-account contracts for MiniGo (`C...` addresses secured by WebAuthn P-256 passkeys).

- **`smart-wallet/`**: Custom account contract implementing `CustomAccountInterface::__check_auth` with WebAuthn `clientDataJSON` challenge binding, `authenticatorData` User-Presence validation, and native Soroban `secp256r1_verify`.
- **`factory/`**: Deterministic deployer contract (`deploy(public_key, salt) -> Address` and `get_address(salt) -> Address`). Deploys and initializes a `C...` smart account in a single transaction with no second passkey prompt.

## Build & Test

```bash
stellar contract build --package minigo-smart-wallet
stellar contract build --package minigo-factory
cargo test
```

## Stellar Testnet Deployment

- **Factory ID:** `CBRE4Q5SLAR5IFGVK2HQUDMO5VTMPMNJ73QNLEHDYG66UGRGXERGGMLC`
- **SmartWallet WASM Hash:** `46d49e022093e73bd63682782b18fd035ee9e5aba1d71ed08293b432dabdfdd4`
