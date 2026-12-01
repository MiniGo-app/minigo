#![no_std]

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractimpl, contracttype,
    crypto::Hash,
    Bytes, BytesN, Env, Vec,
};

const INSTANCE_TTL_THRESHOLD: u32 = 17_280; // ~1 day
const INSTANCE_TTL_EXTEND: u32 = 518_400; // ~30 days
const MAX_CLIENT_DATA_LEN: u32 = 1024;
const MAX_AUTH_DATA_LEN: u32 = 1024;

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    PublicKey,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum AuthError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidPublicKey = 3,
    MalformedSignature = 4,
    KeyMismatch = 5,
    InvalidAuthData = 6,
    UserNotPresent = 7,
    InvalidClientData = 8,
    ChallengeMismatch = 9,
}

/// WebAuthn passkey signature tuple passed in `SorobanAddressCredentials.signature`:
/// `[public_key: BytesN<65>, authenticator_data: Bytes, client_data_json: Bytes, signature: BytesN<64>]`.
#[contracttype]
#[derive(Clone)]
pub struct PasskeySignature {
    pub public_key: BytesN<65>,
    pub authenticator_data: Bytes,
    pub client_data_json: Bytes,
    pub signature: BytesN<64>,
}

#[contract]
pub struct SmartWallet;

#[contractimpl]
impl SmartWallet {
    /// Initializes the smart wallet with an uncompressed secp256r1 (P-256) public key (`0x04 || x || y`).
    pub fn init(env: Env, public_key: BytesN<65>) -> Result<(), AuthError> {
        if env.storage().instance().has(&DataKey::PublicKey) {
            return Err(AuthError::AlreadyInitialized);
        }
        validate_p256_prefix(&public_key)?;
        env.storage().instance().set(&DataKey::PublicKey, &public_key);
        bump_instance(&env);
        Ok(())
    }

    /// Returns the active 65-byte uncompressed secp256r1 public key.
    pub fn public_key(env: Env) -> Result<BytesN<65>, AuthError> {
        bump_instance(&env);
        env.storage()
            .instance()
            .get(&DataKey::PublicKey)
            .ok_or(AuthError::NotInitialized)
    }

    /// Rotates the passkey public key. Requires authorization from this smart wallet itself.
    pub fn rotate_key(env: Env, new_public_key: BytesN<65>) -> Result<(), AuthError> {
        env.current_contract_address().require_auth();
        validate_p256_prefix(&new_public_key)?;
        env.storage().instance().set(&DataKey::PublicKey, &new_public_key);
        bump_instance(&env);
        Ok(())
    }
}

#[contractimpl]
impl CustomAccountInterface for SmartWallet {
    type Signature = PasskeySignature;
    type Error = AuthError;

    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        sig: PasskeySignature,
        _auth_contexts: Vec<Context>,
    ) -> Result<(), AuthError> {
        let stored_key: BytesN<65> = env
            .storage()
            .instance()
            .get(&DataKey::PublicKey)
            .ok_or(AuthError::NotInitialized)?;

        if sig.public_key != stored_key {
            return Err(AuthError::KeyMismatch);
        }

        // Validate authenticatorData: rpIdHash (32) + flags (1) + signCount (4) = 37 bytes minimum.
        let auth_len = sig.authenticator_data.len();
        if auth_len < 37 || auth_len > MAX_AUTH_DATA_LEN {
            return Err(AuthError::InvalidAuthData);
        }
        let flags = sig.authenticator_data.get(32).ok_or(AuthError::InvalidAuthData)?;
        if (flags & 0x01) == 0 {
            return Err(AuthError::UserNotPresent);
        }

        // Validate clientDataJSON size and verify `"type":"webauthn.get"` + base64url(signature_payload).
        let cd_len = sig.client_data_json.len();
        if cd_len == 0 || cd_len > MAX_CLIENT_DATA_LEN {
            return Err(AuthError::InvalidClientData);
        }

        let mut cd_buf = [0u8; MAX_CLIENT_DATA_LEN as usize];
        sig.client_data_json.copy_into_slice(&mut cd_buf[..cd_len as usize]);
        let cd_slice = &cd_buf[..cd_len as usize];

        if !contains_subslice(cd_slice, b"\"type\":\"webauthn.get\"") {
            return Err(AuthError::InvalidClientData);
        }

        let expected_challenge = base64url_encode_32(&signature_payload.to_array());
        if !contains_challenge(cd_slice, &expected_challenge) {
            return Err(AuthError::ChallengeMismatch);
        }

        // WebAuthn signed message = authenticatorData || sha256(clientDataJSON).
        let client_data_hash = env.crypto().sha256(&sig.client_data_json);
        let mut signed_msg = sig.authenticator_data.clone();
        signed_msg.extend_from_array(&client_data_hash.to_array());
        let msg_digest = env.crypto().sha256(&signed_msg);

        env.crypto()
            .secp256r1_verify(&stored_key, &msg_digest, &sig.signature);

        bump_instance(&env);
        Ok(())
    }
}

fn validate_p256_prefix(key: &BytesN<65>) -> Result<(), AuthError> {
    let arr = key.to_array();
    if arr[0] != 0x04 {
        return Err(AuthError::InvalidPublicKey);
    }
    let mut non_zero = false;
    for b in arr[1..].iter() {
        if *b != 0 {
            non_zero = true;
            break;
        }
    }
    if !non_zero {
        return Err(AuthError::InvalidPublicKey);
    }
    Ok(())
}

fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_EXTEND);
}

fn base64url_encode_32(input: &[u8; 32]) -> [u8; 43] {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = [0u8; 43];
    let mut i = 0usize;
    let mut o = 0usize;

    while i + 3 <= 32 {
        let n = ((input[i] as u32) << 16) | ((input[i + 1] as u32) << 8) | (input[i + 2] as u32);
        out[o] = TABLE[((n >> 18) & 0x3f) as usize];
        out[o + 1] = TABLE[((n >> 12) & 0x3f) as usize];
        out[o + 2] = TABLE[((n >> 6) & 0x3f) as usize];
        out[o + 3] = TABLE[(n & 0x3f) as usize];
        i += 3;
        o += 4;
    }
    // 32 mod 3 == 2 remaining bytes -> 3 base64url chars (no '=' padding).
    let n = ((input[30] as u32) << 16) | ((input[31] as u32) << 8);
    out[40] = TABLE[((n >> 18) & 0x3f) as usize];
    out[41] = TABLE[((n >> 12) & 0x3f) as usize];
    out[42] = TABLE[((n >> 6) & 0x3f) as usize];
    out
}

fn contains_challenge(haystack: &[u8], challenge: &[u8; 43]) -> bool {
    let mut pattern = [0u8; 13 + 43 + 1];
    pattern[..13].copy_from_slice(b"\"challenge\":\"");
    pattern[13..56].copy_from_slice(challenge);
    pattern[56] = b'"';
    contains_subslice(haystack, &pattern)
}

fn contains_subslice(haystack: &[u8], needle: &[u8]) -> bool {
    if needle.is_empty() || needle.len() > haystack.len() {
        return false;
    }
    haystack.windows(needle.len()).any(|w| w == needle)
}

#[cfg(test)]
extern crate std;

#[cfg(test)]
mod test {
    use super::*;
    use p256::ecdsa::{signature::Signer, Signature, SigningKey};
    use sha2::{Digest, Sha256};
    use soroban_sdk::{
        auth::ContractContext,
        testutils::Address as _,
        Address, Env, IntoVal, Symbol, Vec,
    };

    fn make_signing_key() -> (SigningKey, [u8; 65]) {
        let sk = SigningKey::from_bytes(&[7u8; 32].into()).unwrap();
        let vk = sk.verifying_key().to_encoded_point(false);
        let mut pub_bytes = [0u8; 65];
        pub_bytes.copy_from_slice(vk.as_bytes());
        (sk, pub_bytes)
    }

    #[test]
    fn test_init_and_check_auth_happy_path() {
        let env = Env::default();
        let contract_id = env.register(SmartWallet, ());
        let client = SmartWalletClient::new(&env, &contract_id);

        let (sk, pub_bytes) = make_signing_key();
        let pub_key = BytesN::from_array(&env, &pub_bytes);
        client.init(&pub_key);
        assert_eq!(client.public_key(), pub_key);

        let payload = env.crypto().sha256(&Bytes::from_slice(&env, &[42u8; 32]));
        let challenge = base64url_encode_32(&payload.to_array());

        let mut cd = std::vec::Vec::new();
        cd.extend_from_slice(b"{\"type\":\"webauthn.get\",\"challenge\":\"");
        cd.extend_from_slice(&challenge);
        cd.extend_from_slice(b"\",\"origin\":\"https://minigo.app\"}");

        let mut auth_data = [0u8; 37];
        auth_data[32] = 0x05; // UP + UV

        let cd_hash = Sha256::digest(&cd);
        let mut msg = std::vec::Vec::from(auth_data.as_slice());
        msg.extend_from_slice(&cd_hash);
        let sig: Signature = sk.sign(&msg);
        let mut sig_bytes = [0u8; 64];
        sig_bytes.copy_from_slice(&sig.normalize_s().unwrap_or(sig).to_bytes());

        let passkey_sig = PasskeySignature {
            public_key: pub_key,
            authenticator_data: Bytes::from_slice(&env, &auth_data),
            client_data_json: Bytes::from_slice(&env, &cd),
            signature: BytesN::from_array(&env, &sig_bytes),
        };

        let ctx = Context::Contract(ContractContext {
            contract: Address::generate(&env),
            fn_name: Symbol::new(&env, "transfer"),
            args: Vec::new(&env),
        });
        env.try_invoke_contract_check_auth::<AuthError>(
            &contract_id,
            &BytesN::from_array(&env, &payload.to_array()),
            passkey_sig.into_val(&env),
            &Vec::from_array(&env, [ctx]),
        )
        .unwrap();
    }

    #[test]
    fn test_rejects_wrong_challenge() {
        let env = Env::default();
        let contract_id = env.register(SmartWallet, ());
        let client = SmartWalletClient::new(&env, &contract_id);

        let (sk, pub_bytes) = make_signing_key();
        let pub_key = BytesN::from_array(&env, &pub_bytes);
        client.init(&pub_key);

        let payload = env.crypto().sha256(&Bytes::from_slice(&env, &[42u8; 32]));
        let wrong_challenge = base64url_encode_32(&[99u8; 32]);

        let mut cd = std::vec::Vec::new();
        cd.extend_from_slice(b"{\"type\":\"webauthn.get\",\"challenge\":\"");
        cd.extend_from_slice(&wrong_challenge);
        cd.extend_from_slice(b"\"}");

        let mut auth_data = [0u8; 37];
        auth_data[32] = 0x01;
        let cd_hash = Sha256::digest(&cd);
        let mut msg = std::vec::Vec::from(auth_data.as_slice());
        msg.extend_from_slice(&cd_hash);
        let sig: Signature = sk.sign(&msg);
        let mut sig_bytes = [0u8; 64];
        sig_bytes.copy_from_slice(&sig.normalize_s().unwrap_or(sig).to_bytes());

        let passkey_sig = PasskeySignature {
            public_key: pub_key,
            authenticator_data: Bytes::from_slice(&env, &auth_data),
            client_data_json: Bytes::from_slice(&env, &cd),
            signature: BytesN::from_array(&env, &sig_bytes),
        };

        let res = env.try_invoke_contract_check_auth::<AuthError>(
            &contract_id,
            &BytesN::from_array(&env, &payload.to_array()),
            passkey_sig.into_val(&env),
            &Vec::new(&env),
        );
        assert!(res.is_err());
    }
}
