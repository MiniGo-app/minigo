#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, Address, BytesN, Env, IntoVal, Symbol, Val, Vec,
};

const INSTANCE_TTL_THRESHOLD: u32 = 17_280; // ~1 day
const INSTANCE_TTL_EXTEND: u32 = 518_400; // ~30 days
const PERSISTENT_TTL_THRESHOLD: u32 = 17_280;
const PERSISTENT_TTL_EXTEND: u32 = 518_400;

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    WalletWasmHash,
    Deployed(BytesN<32>),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum FactoryError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidPublicKey = 3,
    AlreadyDeployed = 4,
}

#[contract]
pub struct SmartWalletFactory;

#[contractimpl]
impl SmartWalletFactory {
    /// Initializes the factory with an admin address and the compiled SmartWallet WASM hash.
    pub fn init(env: Env, admin: Address, wallet_wasm_hash: BytesN<32>) -> Result<(), FactoryError> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(FactoryError::AlreadyInitialized);
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::WalletWasmHash, &wallet_wasm_hash);
        bump_instance(&env);
        Ok(())
    }

    /// Updates the SmartWallet WASM hash for future deployments. Admin-only.
    pub fn set_wasm_hash(env: Env, new_wasm_hash: BytesN<32>) -> Result<(), FactoryError> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(FactoryError::NotInitialized)?;
        admin.require_auth();
        env.storage().instance().set(&DataKey::WalletWasmHash, &new_wasm_hash);
        bump_instance(&env);
        Ok(())
    }

    /// Deterministically computes the C... address for a given 32-byte salt (`sha256(credentialId)`).
    pub fn get_address(env: Env, salt: BytesN<32>) -> Address {
        env.deployer().with_current_contract(salt).deployed_address()
    }

    /// Deploys and initializes a new SmartWallet C... contract for the given P-256 public key and salt.
    pub fn deploy(env: Env, public_key: BytesN<65>, salt: BytesN<32>) -> Result<Address, FactoryError> {
        let wasm_hash: BytesN<32> = env
            .storage()
            .instance()
            .get(&DataKey::WalletWasmHash)
            .ok_or(FactoryError::NotInitialized)?;

        validate_p256_prefix(&public_key)?;

        let deployed_key = DataKey::Deployed(salt.clone());
        if env.storage().persistent().has(&deployed_key) {
            return Err(FactoryError::AlreadyDeployed);
        }

        let wallet_address = env
            .deployer()
            .with_current_contract(salt)
            .deploy_v2(wasm_hash, ());

        let init_args: Vec<Val> = Vec::from_array(&env, [public_key.into_val(&env)]);
        env.invoke_contract::<Val>(&wallet_address, &Symbol::new(&env, "init"), init_args);

        env.storage().persistent().set(&deployed_key, &true);
        env.storage()
            .persistent()
            .extend_ttl(&deployed_key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND);
        bump_instance(&env);

        Ok(wallet_address)
    }
}

fn validate_p256_prefix(key: &BytesN<65>) -> Result<(), FactoryError> {
    let arr = key.to_array();
    if arr[0] != 0x04 {
        return Err(FactoryError::InvalidPublicKey);
    }
    let mut non_zero = false;
    for b in arr[1..].iter() {
        if *b != 0 {
            non_zero = true;
            break;
        }
    }
    if !non_zero {
        return Err(FactoryError::InvalidPublicKey);
    }
    Ok(())
}

fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_EXTEND);
}

#[cfg(test)]
extern crate std;

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::{testutils::Address as _, Env};

    const WALLET_WASM: &[u8] = include_bytes!("../../target/wasm32v1-none/release/minigo_smart_wallet.wasm");

    #[test]
    fn test_factory_address_determinism_and_deploy() {
        let env = Env::default();
        env.mock_all_auths();

        let admin = Address::generate(&env);
        let wasm_hash = env.deployer().upload_contract_wasm(WALLET_WASM);

        let factory_id = env.register(SmartWalletFactory, ());
        let factory = SmartWalletFactoryClient::new(&env, &factory_id);
        factory.init(&admin, &wasm_hash);

        let salt = BytesN::from_array(&env, &[11u8; 32]);
        let expected_addr = factory.get_address(&salt);

        let mut pub_bytes = [1u8; 65];
        pub_bytes[0] = 0x04;
        let pub_key = BytesN::from_array(&env, &pub_bytes);

        let deployed_addr = factory.deploy(&pub_key, &salt);
        assert_eq!(deployed_addr, expected_addr);

        let stored_key: BytesN<65> = env.invoke_contract(&deployed_addr, &Symbol::new(&env, "public_key"), Vec::new(&env));
        assert_eq!(stored_key, pub_key);

        // Duplicate deploy for the same salt must fail.
        let dup = factory.try_deploy(&pub_key, &salt);
        assert!(dup.is_err());
    }
}
