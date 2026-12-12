//! LiteSVM harness for gap_cover: the real SBF program, the real SPL token
//! program and the real Ed25519 precompile. Nothing is mocked.
//!
//! Build first: `cargo build-sbf` (in programs/gap-cover), then `cargo test`.

#![allow(dead_code)]

use anchor_lang::prelude::{Clock, Pubkey};
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::solana_program::program_pack::Pack;
use anchor_lang::{AccountDeserialize, InstructionData, ToAccountMetas};
use anchor_spl::token::spl_token;
use ed25519_dalek::{Signer as _, SigningKey};
use gap_cover::quote::{quote_message, ED25519_PROGRAM_ID};
use gap_cover::state::{Policy, Pool, Series, UnderwriterPosition};
use gap_cover::{accounts as acc, instruction as ix, BuyCoverArgs, InitPoolArgs};
use litesvm::LiteSVM;
use solana_keypair::Keypair;
use solana_message::Message;
use solana_signer::Signer as _;
use solana_transaction::Transaction;

pub const PROGRAM_SO: &[u8] = include_bytes!("../../target/deploy/gap_cover.so");
pub const USDC: u64 = 1_000_000;
pub const NVDA: [u8; 8] = *b"NVDA\0\0\0\0";
pub const TSLA: [u8; 8] = *b"TSLA\0\0\0\0";
pub const LOCKUP: i64 = 3_600;
pub const CLAIM_WINDOW: i64 = 7 * 86_400;
pub const SYSVAR_IX: Pubkey = solana_instructions_sysvar::ID;
pub const BPF_UPGRADEABLE: Pubkey = anchor_lang::solana_program::bpf_loader_upgradeable::ID;

pub fn program_data() -> Pubkey {
    Pubkey::find_program_address(&[gap_cover::ID.as_ref()], &BPF_UPGRADEABLE).0
}

pub fn pda(seeds: &[&[u8]]) -> Pubkey {
    Pubkey::find_program_address(seeds, &gap_cover::ID).0
}

pub struct Env {
    pub svm: LiteSVM,
    pub admin: Keypair,
    pub settler: Keypair,
    pub quote_key: SigningKey,
    pub mint: Pubkey,
    pub pool: Pubkey,
    pub vault: Pubkey,
}

impl Env {
    /// A pool with NVDA listed (cap 50k USDC), TSLA listed (cap 1k).
    pub fn new() -> Self {
        let mut svm = LiteSVM::new().with_precompiles();
        svm.add_program(gap_cover::ID, PROGRAM_SO).unwrap();
        let admin = Keypair::new();
        let settler = Keypair::new();
        for k in [&admin, &settler] {
            svm.airdrop(&k.pubkey(), 100_000_000_000).unwrap();
        }
        let mut c = svm.get_sysvar::<Clock>();
        c.unix_timestamp = 1_765_000_000;
        svm.set_sysvar(&c);
        let quote_key = SigningKey::from_bytes(&[42u8; 32]);
        let mut env = Env {
            svm,
            admin,
            settler,
            quote_key,
            mint: Pubkey::default(),
            pool: Pubkey::default(),
            vault: Pubkey::default(),
        };
        let admin_pk = env.admin.pubkey();
        env.set_upgrade_authority(admin_pk);
        env.mint = env.new_mint();
        env.pool = pda(&[b"pool", env.mint.as_ref()]);
        env.vault = pda(&[b"vault", env.pool.as_ref()]);
        env.init_pool().unwrap();
        env.set_cap(NVDA, 50_000 * USDC).unwrap();
        env.set_cap(TSLA, 1_000 * USDC).unwrap();
        env
    }

    /// LiteSVM deploys with no upgrade authority; give it one, as a real
    /// deploy has, by rewriting the ProgramData header.
    pub fn set_upgrade_authority(&mut self, who: Pubkey) {
        let mut a = self.svm.get_account(&program_data()).unwrap();
        a.data[12] = 1;
        a.data[13..45].copy_from_slice(who.as_ref());
        self.svm.set_account(program_data(), a).unwrap();
    }

    pub fn quote_pubkey(&self) -> Pubkey {
        Pubkey::new_from_array(self.quote_key.verifying_key().to_bytes())
    }

    pub fn now(&self) -> i64 {
        self.svm.get_sysvar::<Clock>().unix_timestamp
    }

    pub fn warp_to(&mut self, ts: i64) {
        let mut c = self.svm.get_sysvar::<Clock>();
        c.slot += 10;
        c.unix_timestamp = ts;
        self.svm.set_sysvar(&c);
        self.svm.expire_blockhash();
    }

    pub fn user(&mut self, usdc: u64) -> (Keypair, Pubkey) {
        let k = Keypair::new();
        self.svm.airdrop(&k.pubkey(), 10_000_000_000).unwrap();
        let ta = self.token_account(&k.pubkey(), usdc);
        (k, ta)
    }

    fn new_mint(&mut self) -> Pubkey {
        let key = Keypair::new().pubkey();
        let mut data = vec![0u8; spl_token::state::Mint::LEN];
        spl_token::state::Mint {
            mint_authority: Some(self.admin.pubkey()).into(),
            supply: u64::MAX / 2,
            decimals: 6,
            is_initialized: true,
            freeze_authority: None.into(),
        }
        .pack_into_slice(&mut data);
        self.put(key, spl_token::ID, data);
        key
    }

    pub fn token_account(&mut self, owner: &Pubkey, amount: u64) -> Pubkey {
        let key = Keypair::new().pubkey();
        let mut data = vec![0u8; spl_token::state::Account::LEN];
        spl_token::state::Account {
            mint: self.mint,
            owner: *owner,
            amount,
            delegate: None.into(),
            state: spl_token::state::AccountState::Initialized,
            is_native: None.into(),
            delegated_amount: 0,
            close_authority: None.into(),
        }
        .pack_into_slice(&mut data);
        self.put(key, spl_token::ID, data);
        key
    }

    fn put(&mut self, key: Pubkey, owner: Pubkey, data: Vec<u8>) {
        let lamports = self.svm.minimum_balance_for_rent_exemption(data.len());
        self.svm
            .set_account(
                key,
                solana_account::Account { lamports, data, owner, executable: false, rent_epoch: 0 },
            )
            .unwrap();
    }

    pub fn balance(&self, key: &Pubkey) -> u64 {
        let a = self.svm.get_account(key).unwrap();
        spl_token::state::Account::unpack(&a.data).unwrap().amount
    }

    pub fn exists(&self, key: &Pubkey) -> bool {
        self.svm.get_account(key).is_some_and(|a| a.lamports > 0)
    }

    fn load<T: AccountDeserialize>(&self, key: &Pubkey) -> T {
        let a = self.svm.get_account(key).unwrap();
        T::try_deserialize(&mut a.data.as_slice()).unwrap()
    }
    pub fn pool_state(&self) -> Pool {
        self.load(&self.pool)
    }
    pub fn series_state(&self, k: &Pubkey) -> Series {
        self.load(k)
    }
    pub fn policy_state(&self, k: &Pubkey) -> Policy {
        self.load(k)
    }
    pub fn position_state(&self, owner: &Pubkey) -> UnderwriterPosition {
        self.load(&self.position(owner))
    }

    pub fn position(&self, owner: &Pubkey) -> Pubkey {
        pda(&[b"position", self.pool.as_ref(), owner.as_ref()])
    }
    pub fn series(&self, stock: [u8; 8], freeze_ts: i64) -> Pubkey {
        pda(&[b"series", self.pool.as_ref(), &stock, &freeze_ts.to_le_bytes()])
    }
    pub fn policy(&self, series: &Pubkey, buyer: &Pubkey, nonce: u64) -> Pubkey {
        pda(&[b"policy", series.as_ref(), buyer.as_ref(), &nonce.to_le_bytes()])
    }

    /// Send one transaction. Err carries the error and program logs.
    pub fn send(&mut self, ixs: &[Instruction], signers: &[&Keypair]) -> Result<(), String> {
        let payer = signers[0].pubkey();
        let msg = Message::new(ixs, Some(&payer));
        let tx = Transaction::new(signers, msg, self.svm.latest_blockhash());
        let r = self
            .svm
            .send_transaction(tx)
            .map(|_| ())
            .map_err(|e| format!("{:?}\n{}", e.err, e.meta.logs.join("\n")));
        self.svm.expire_blockhash();
        r
    }

    pub fn ix<A: ToAccountMetas, D: InstructionData>(accounts: A, data: D) -> Instruction {
        Instruction { program_id: gap_cover::ID, accounts: accounts.to_account_metas(None), data: data.data() }
    }

    // -- instructions ----------------------------------------------------------

    pub fn init_pool(&mut self) -> Result<(), String> {
        let a = self.admin.insecure_clone();
        self.init_pool_as(&a)
    }

    pub fn init_pool_as(&mut self, who: &Keypair) -> Result<(), String> {
        let i = Env::ix(
            acc::InitPool {
                admin: who.pubkey(),
                usdc_mint: self.mint,
                pool: self.pool,
                vault: self.vault,
                program: gap_cover::ID,
                program_data: program_data(),
                token_program: spl_token::ID,
                system_program: anchor_lang::system_program::ID,
            },
            ix::InitPool {
                args: InitPoolArgs {
                    settler: self.settler.pubkey(),
                    quote_signer: self.quote_pubkey(),
                    lockup_secs: LOCKUP,
                    claim_window_secs: CLAIM_WINDOW,
                },
            },
        );
        self.send(&[i], &[who])
    }

    pub fn set_cap_as(&mut self, who: &Keypair, stock: [u8; 8], cap: u64) -> Result<(), String> {
        let i = Env::ix(acc::AdminOnly { admin: who.pubkey(), pool: self.pool }, ix::SetStockCap { stock, cap });
        self.send(&[i], &[who])
    }
    pub fn set_cap(&mut self, stock: [u8; 8], cap: u64) -> Result<(), String> {
        let a = self.admin.insecure_clone();
        self.set_cap_as(&a, stock, cap)
    }

    pub fn deposit(&mut self, owner: &Keypair, source: Pubkey, amount: u64) -> Result<(), String> {
        let i = Env::ix(
            acc::Deposit {
                owner: owner.pubkey(),
                pool: self.pool,
                usdc_mint: self.mint,
                vault: self.vault,
                source,
                position: self.position(&owner.pubkey()),
                token_program: spl_token::ID,
                system_program: anchor_lang::system_program::ID,
            },
            ix::Deposit { amount },
        );
        self.send(&[i], &[owner])
    }

    pub fn withdraw(&mut self, owner: &Keypair, destination: Pubkey, shares: u64) -> Result<(), String> {
        let i = Env::ix(
            acc::Withdraw {
                owner: owner.pubkey(),
                pool: self.pool,
                usdc_mint: self.mint,
                vault: self.vault,
                destination,
                position: self.position(&owner.pubkey()),
                token_program: spl_token::ID,
            },
            ix::Withdraw { shares },
        );
        self.send(&[i], &[owner])
    }

    pub fn open_series_as(&mut self, who: &Keypair, stock: [u8; 8], freeze_ts: i64, settle_ts: i64) -> Result<Pubkey, String> {
        let series = self.series(stock, freeze_ts);
        let i = Env::ix(
            acc::OpenSeries {
                admin: who.pubkey(),
                pool: self.pool,
                series,
                system_program: anchor_lang::system_program::ID,
            },
            ix::OpenSeries { stock, freeze_ts, settle_ts },
        );
        self.send(&[i], &[who])?;
        Ok(series)
    }
    pub fn open_series(&mut self, stock: [u8; 8], freeze_ts: i64, settle_ts: i64) -> Result<Pubkey, String> {
        let a = self.admin.insecure_clone();
        self.open_series_as(&a, stock, freeze_ts, settle_ts)
    }

    pub fn mark_freeze_as(&mut self, who: &Keypair, series: Pubkey, price: u64) -> Result<(), String> {
        let i = Env::ix(
            acc::Settle { settler: who.pubkey(), pool: self.pool, series },
            ix::MarkFreeze { reference_close: price },
        );
        self.send(&[i], &[who])
    }
    pub fn mark_freeze(&mut self, series: Pubkey, price: u64) -> Result<(), String> {
        let s = self.settler.insecure_clone();
        self.mark_freeze_as(&s, series, price)
    }

    pub fn settle_as(&mut self, who: &Keypair, series: Pubkey, price: u64) -> Result<(), String> {
        let i = Env::ix(
            acc::Settle { settler: who.pubkey(), pool: self.pool, series },
            ix::SettleSeries { settlement_price: price },
        );
        self.send(&[i], &[who])
    }
    pub fn settle(&mut self, series: Pubkey, price: u64) -> Result<(), String> {
        let s = self.settler.insecure_clone();
        self.settle_as(&s, series, price)
    }

    pub fn quote(&self, series: &Pubkey, buyer: &Pubkey, args: &BuyCoverArgs) -> Vec<u8> {
        let stock = self.series_state(series).stock;
        quote_message(&gap_cover::ID, &self.pool, series, buyer, &stock, args).to_vec()
    }

    pub fn buy_cover_ix(&self, buyer: &Pubkey, source: Pubkey, series: Pubkey, args: BuyCoverArgs) -> Instruction {
        Env::ix(
            acc::BuyCover {
                buyer: *buyer,
                pool: self.pool,
                series,
                policy: self.policy(&series, buyer, args.nonce),
                usdc_mint: self.mint,
                vault: self.vault,
                source,
                instructions: SYSVAR_IX,
                token_program: spl_token::ID,
                system_program: anchor_lang::system_program::ID,
            },
            ix::BuyCover { args },
        )
    }

    /// The normal purchase: the server's signature over the exact terms.
    pub fn buy(&mut self, buyer: &Keypair, source: Pubkey, series: Pubkey, args: BuyCoverArgs) -> Result<Pubkey, String> {
        let msg = self.quote(&series, &buyer.pubkey(), &args);
        let sig = ed25519_ix(&self.quote_key, &msg);
        let buy = self.buy_cover_ix(&buyer.pubkey(), source, series, args);
        self.send(&[sig, buy], &[buyer])?;
        Ok(self.policy(&series, &buyer.pubkey(), args.nonce))
    }

    /// Anyone may send a claim; the payout must go to the buyer's token account.
    pub fn claim(&mut self, claimer: &Keypair, series: Pubkey, policy: Pubkey, destination: Pubkey) -> Result<(), String> {
        let i = Env::ix(
            acc::Claim {
                claimer: claimer.pubkey(),
                pool: self.pool,
                series,
                policy,
                usdc_mint: self.mint,
                vault: self.vault,
                destination,
                token_program: spl_token::ID,
            },
            ix::Claim {},
        );
        self.send(&[i], &[claimer])
    }

    pub fn void_series(&mut self, who: &Keypair, series: Pubkey) -> Result<(), String> {
        let i = Env::ix(acc::VoidSeries { admin: who.pubkey(), pool: self.pool, series }, ix::VoidSeries {});
        self.send(&[i], &[who])
    }

    pub fn expire(&mut self, cranker: &Keypair, series: Pubkey, policy: Pubkey, buyer: Pubkey) -> Result<(), String> {
        let i = Env::ix(acc::Expire { pool: self.pool, series, policy, buyer }, ix::Expire {});
        self.send(&[i], &[cranker])
    }
}

/// Ed25519 precompile instruction with one signature, all data inline
/// (the layout of solana_ed25519_program::new_ed25519_instruction).
pub fn ed25519_ix(key: &SigningKey, msg: &[u8]) -> Instruction {
    let sig = key.sign(msg).to_bytes();
    ed25519_ix_raw(&key.verifying_key().to_bytes(), &sig, msg)
}

pub fn ed25519_ix_raw(pubkey: &[u8; 32], sig: &[u8; 64], msg: &[u8]) -> Instruction {
    let pk_off: u16 = 16;
    let sig_off: u16 = 48;
    let msg_off: u16 = 112;
    let mut d = vec![1u8, 0];
    for v in [sig_off, u16::MAX, pk_off, u16::MAX, msg_off, msg.len() as u16, u16::MAX] {
        d.extend_from_slice(&v.to_le_bytes());
    }
    d.extend_from_slice(pubkey);
    d.extend_from_slice(sig);
    d.extend_from_slice(msg);
    Instruction { program_id: ED25519_PROGRAM_ID, accounts: Vec::<AccountMeta>::new(), data: d }
}
