//! LiteSVM harness for replica_lending: the real SBF program with the real SPL Token
//! and Token-2022 programs. Collateral is a Token-2022 mint with the Scaled UI Amount
//! extension, as xStocks are. Nothing is mocked.
//!
//! Build first: `cargo build-sbf --arch v3` (in programs/replica-lending), then `cargo test`.

#![allow(dead_code)]

use anchor_lang::prelude::{Clock, Pubkey};
use anchor_lang::solana_program::instruction::Instruction;
use anchor_lang::solana_program::program_pack::Pack;
use anchor_lang::solana_program::system_instruction;
use anchor_lang::{AccountDeserialize, InstructionData, ToAccountMetas};
use anchor_spl::token::spl_token;
use anchor_spl::token_2022::spl_token_2022;
use litesvm::LiteSVM;
use replica_lending::state::{Market, Obligation, PriceFeed, Protocol};
use replica_lending::{accounts as acc, instruction as ix, MarketParams, ReserveParams};
use solana_keypair::Keypair;
use solana_message::Message;
use solana_signer::Signer as _;
use solana_transaction::Transaction;

pub const PROGRAM_SO: &[u8] = include_bytes!("../../target/deploy/replica_lending.so");
pub const USDC: u64 = 1_000_000;
/// One replica share in raw units (8 decimals, as xStocks).
pub const SHARE: u64 = 100_000_000;
pub const E8: u64 = 100_000_000;
pub const TSLA: [u8; 8] = *b"TSLAx\0\0\0";
pub const NVDA: [u8; 8] = *b"NVDAx\0\0\0";
pub const T0: i64 = 1_765_000_000;

pub fn pda(seeds: &[&[u8]]) -> Pubkey {
    Pubkey::find_program_address(seeds, &replica_lending::ID).0
}

pub struct Env {
    pub svm: LiteSVM,
    pub admin: Keypair,
    pub keeper: Keypair,
    pub usdc: Pubkey,
    pub market: Pubkey,
    pub liquidity: Pubkey,
    /// Collateral mints (Token-2022, Scaled UI) by reserve slot.
    pub mints: Vec<Pubkey>,
}

impl Env {
    /// A Kamino-style market (close factor 20%, 0 APR) with TSLAx in slot 0 at $400
    /// (LTV 50%, threshold 65%, bonus 5%) and NVDAx in slot 1 at $180, and 1M USDC of liquidity.
    pub fn new() -> Self {
        Self::with(Protocol::Kamino, 2_000, 0)
    }

    pub fn with(protocol: Protocol, close_factor_bps: u16, borrow_rate_bps: u16) -> Self {
        let mut svm = LiteSVM::new();
        svm.add_program(replica_lending::ID, PROGRAM_SO).unwrap();
        let admin = Keypair::new();
        let keeper = Keypair::new();
        for k in [&admin, &keeper] {
            svm.airdrop(&k.pubkey(), 100_000_000_000).unwrap();
        }
        let mut c = svm.get_sysvar::<Clock>();
        c.unix_timestamp = T0;
        svm.set_sysvar(&c);
        let mut env = Env {
            svm,
            admin,
            keeper,
            usdc: Pubkey::default(),
            market: Pubkey::default(),
            liquidity: Pubkey::default(),
            mints: vec![],
        };
        env.usdc = env.new_mint(spl_token::ID, 6, None);
        env.market = pda(&[b"market", env.admin.pubkey().as_ref(), &[0]]);
        env.liquidity = pda(&[b"liquidity", env.market.as_ref()]);
        let params = MarketParams {
            keeper: env.keeper.pubkey(),
            close_factor_bps,
            borrow_rate_bps,
            swap_fee_bps: 50,
            max_price_age_secs: 3_600,
        };
        env.init_market(protocol, params).unwrap();
        let tsla = env.new_mint(spl_token_2022::ID, 8, Some(1.0));
        let nvda = env.new_mint(spl_token_2022::ID, 8, Some(1.0028));
        env.mints = vec![tsla, nvda];
        let p = ReserveParams { ltv_bps: 5_000, liq_threshold_bps: 6_500, liq_bonus_bps: 500 };
        env.add_reserve(0, TSLA, tsla, p, 400 * E8).unwrap();
        env.add_reserve(1, NVDA, nvda, p, 180 * E8).unwrap();
        let admin_usdc = env.token_account(spl_token::ID, env.usdc, &env.admin.pubkey(), 1_000_000 * USDC);
        let a = env.admin.insecure_clone();
        env.transfer_usdc(&a, admin_usdc, env.liquidity, 1_000_000 * USDC).unwrap();
        env
    }

    pub fn now(&self) -> i64 {
        self.svm.get_sysvar::<Clock>().unix_timestamp
    }

    pub fn warp(&mut self, secs: i64) {
        let mut c = self.svm.get_sysvar::<Clock>();
        c.slot += 10;
        c.unix_timestamp += secs;
        self.svm.set_sysvar(&c);
        self.svm.expire_blockhash();
    }

    /// A mint through the real token program; Token-2022 mints get the Scaled UI extension.
    pub fn new_mint(&mut self, program: Pubkey, decimals: u8, multiplier: Option<f64>) -> Pubkey {
        let mint = Keypair::new();
        let len = if multiplier.is_some() {
            spl_token_2022::extension::ExtensionType::try_calculate_account_len::<spl_token_2022::state::Mint>(&[
                spl_token_2022::extension::ExtensionType::ScaledUiAmount,
            ])
            .unwrap()
        } else {
            spl_token::state::Mint::LEN
        };
        let rent = self.svm.minimum_balance_for_rent_exemption(len);
        let mut ixs = vec![system_instruction::create_account(&self.admin.pubkey(), &mint.pubkey(), rent, len as u64, &program)];
        if let Some(m) = multiplier {
            ixs.push(
                spl_token_2022::extension::scaled_ui_amount::instruction::initialize(
                    &program,
                    &mint.pubkey(),
                    Some(self.admin.pubkey()),
                    m,
                )
                .unwrap(),
            );
        }
        ixs.push(spl_token_2022::instruction::initialize_mint2(&program, &mint.pubkey(), &self.admin.pubkey(), None, decimals).unwrap());
        let a = self.admin.insecure_clone();
        self.send(&ixs, &[&a, &mint]).unwrap();
        mint.pubkey()
    }

    /// A token account holding `amount`, minted by the admin.
    pub fn token_account(&mut self, program: Pubkey, mint: Pubkey, owner: &Pubkey, amount: u64) -> Pubkey {
        let ta = Keypair::new();
        let len = if program == spl_token::ID {
            spl_token::state::Account::LEN
        } else {
            spl_token_2022::extension::ExtensionType::try_calculate_account_len::<spl_token_2022::state::Account>(&[])
                .unwrap()
        };
        let rent = self.svm.minimum_balance_for_rent_exemption(len);
        let mut ixs = vec![
            system_instruction::create_account(&self.admin.pubkey(), &ta.pubkey(), rent, len as u64, &program),
            spl_token_2022::instruction::initialize_account3(&program, &ta.pubkey(), &mint, owner).unwrap(),
        ];
        if amount > 0 {
            ixs.push(spl_token_2022::instruction::mint_to(&program, &mint, &ta.pubkey(), &self.admin.pubkey(), &[], amount).unwrap());
        }
        let a = self.admin.insecure_clone();
        self.send(&ixs, &[&a, &ta]).unwrap();
        ta.pubkey()
    }

    pub fn balance(&self, key: &Pubkey) -> u64 {
        let a = self.svm.get_account(key).unwrap();
        // Base account layout is identical for both programs: amount at bytes 64..72.
        u64::from_le_bytes(a.data[64..72].try_into().unwrap())
    }

    fn load<T: AccountDeserialize>(&self, key: &Pubkey) -> T {
        let a = self.svm.get_account(key).unwrap();
        T::try_deserialize(&mut a.data.as_slice()).unwrap()
    }
    pub fn market_state(&self) -> Market {
        self.load(&self.market)
    }
    pub fn obligation_state(&self, k: &Pubkey) -> Obligation {
        self.load(k)
    }
    pub fn feed_state(&self, slot: usize) -> PriceFeed {
        self.load(&self.feed(slot))
    }

    pub fn feed(&self, slot: usize) -> Pubkey {
        pda(&[b"feed", self.market.as_ref(), self.mints[slot].as_ref()])
    }
    pub fn vault(&self, slot: usize) -> Pubkey {
        pda(&[b"collateral", self.market.as_ref(), self.mints[slot].as_ref()])
    }
    pub fn obligation(&self, owner: &Pubkey, seed: u8) -> Pubkey {
        pda(&[b"obligation", self.market.as_ref(), owner.as_ref(), &[seed]])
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
        Instruction { program_id: replica_lending::ID, accounts: accounts.to_account_metas(None), data: data.data() }
    }

    fn with_feeds(&self, mut i: Instruction) -> Instruction {
        for s in 0..self.mints.len() {
            i.accounts.push(anchor_lang::solana_program::instruction::AccountMeta::new_readonly(self.feed(s), false));
        }
        i
    }

    // -- instructions ----------------------------------------------------------

    pub fn init_market(&mut self, protocol: Protocol, params: MarketParams) -> Result<(), String> {
        let i = Env::ix(
            acc::InitMarket {
                admin: self.admin.pubkey(),
                quote_mint: self.usdc,
                market: self.market,
                liquidity_vault: self.liquidity,
                quote_token_program: spl_token::ID,
                system_program: anchor_lang::system_program::ID,
            },
            ix::InitMarket { id: 0, protocol, params },
        );
        let a = self.admin.insecure_clone();
        self.send(&[i], &[&a])
    }

    pub fn add_reserve_as(
        &mut self,
        who: &Keypair,
        slot: u8,
        symbol: [u8; 8],
        mint: Pubkey,
        params: ReserveParams,
        price: u64,
    ) -> Result<(), String> {
        let i = Env::ix(
            acc::AddReserve {
                admin: who.pubkey(),
                market: self.market,
                mint,
                feed: pda(&[b"feed", self.market.as_ref(), mint.as_ref()]),
                vault: pda(&[b"collateral", self.market.as_ref(), mint.as_ref()]),
                token_program: spl_token_2022::ID,
                system_program: anchor_lang::system_program::ID,
            },
            ix::AddReserve { slot, symbol, params, price },
        );
        self.send(&[i], &[who])
    }
    pub fn add_reserve(&mut self, slot: u8, symbol: [u8; 8], mint: Pubkey, params: ReserveParams, price: u64) -> Result<(), String> {
        let a = self.admin.insecure_clone();
        self.add_reserve_as(&a, slot, symbol, mint, params, price)
    }

    pub fn post_price_as(&mut self, who: &Keypair, slot: usize, price: u64, open: bool) -> Result<(), String> {
        let i = Env::ix(
            acc::PostPrice { keeper: who.pubkey(), market: self.market, feed: self.feed(slot) },
            ix::PostPrice { price, market_open: open, source_change_ts: 0 },
        );
        self.send(&[i], &[who])
    }
    pub fn post_price_src(&mut self, slot: usize, price: u64, open: bool, src: i64) -> Result<(), String> {
        let i = Env::ix(
            acc::PostPrice { keeper: self.keeper.pubkey(), market: self.market, feed: self.feed(slot) },
            ix::PostPrice { price, market_open: open, source_change_ts: src },
        );
        let k = self.keeper.insecure_clone();
        self.send(&[i], &[&k])
    }
    pub fn post_price(&mut self, slot: usize, price: u64, open: bool) -> Result<(), String> {
        let k = self.keeper.insecure_clone();
        self.post_price_as(&k, slot, price, open)
    }
    /// Keeper refreshes every feed at its current price (a crank).
    pub fn crank(&mut self) {
        for s in 0..self.mints.len() {
            let p = self.feed_state(s).price;
            self.post_price(s, p, true).unwrap();
        }
    }

    pub fn transfer_usdc(&mut self, from: &Keypair, src: Pubkey, dst: Pubkey, amount: u64) -> Result<(), String> {
        let i = spl_token::instruction::transfer(&spl_token::ID, &src, &dst, &from.pubkey(), &[], amount).unwrap();
        self.send(&[i], &[from])
    }

    /// A borrower with an obligation (seed 0), `shares` of slot 0 in a wallet account and an empty USDC account.
    pub fn borrower(&mut self, shares: u64) -> User {
        let k = Keypair::new();
        self.svm.airdrop(&k.pubkey(), 10_000_000_000).unwrap();
        let coll = vec![
            self.token_account(spl_token_2022::ID, self.mints[0], &k.pubkey(), shares),
            self.token_account(spl_token_2022::ID, self.mints[1], &k.pubkey(), shares),
        ];
        let usdc = self.token_account(spl_token::ID, self.usdc, &k.pubkey(), 0);
        let obligation = self.obligation(&k.pubkey(), 0);
        let i = Env::ix(
            acc::InitObligation {
                payer: k.pubkey(),
                owner: k.pubkey(),
                market: self.market,
                obligation,
                system_program: anchor_lang::system_program::ID,
            },
            ix::InitObligation { seed: 0 },
        );
        self.send(&[i], &[&k]).unwrap();
        User { key: k, coll, usdc, obligation }
    }

    fn move_collateral(&self, u: &User, slot: usize) -> acc::MoveCollateral {
        acc::MoveCollateral {
            owner: u.key.pubkey(),
            market: self.market,
            obligation: u.obligation,
            mint: self.mints[slot],
            vault: self.vault(slot),
            user_token: u.coll[slot],
            token_program: spl_token_2022::ID,
        }
    }

    pub fn deposit(&mut self, u: &User, slot: usize, amount: u64) -> Result<(), String> {
        let i = Env::ix(self.move_collateral(u, slot), ix::Deposit { slot: slot as u8, amount });
        self.send(&[i], &[&u.key])
    }

    pub fn withdraw(&mut self, u: &User, slot: usize, amount: u64) -> Result<(), String> {
        let i = self.with_feeds(Env::ix(self.move_collateral(u, slot), ix::Withdraw { slot: slot as u8, amount }));
        self.send(&[i], &[&u.key])
    }

    pub fn borrow_ix(&self, u: &User, amount: u64, feeds: bool) -> Instruction {
        let i = Env::ix(
            acc::MoveDebt {
                owner: u.key.pubkey(),
                market: self.market,
                obligation: u.obligation,
                quote_mint: self.usdc,
                liquidity_vault: self.liquidity,
                user_token: u.usdc,
                token_program: spl_token::ID,
            },
            ix::Borrow { amount },
        );
        if feeds {
            self.with_feeds(i)
        } else {
            i
        }
    }
    pub fn borrow(&mut self, u: &User, amount: u64) -> Result<(), String> {
        let i = self.borrow_ix(u, amount, true);
        self.send(&[i], &[&u.key])
    }

    pub fn repay(&mut self, payer: &Keypair, payer_token: Pubkey, obligation: Pubkey, amount: u64) -> Result<(), String> {
        let i = Env::ix(
            acc::Repay {
                payer: payer.pubkey(),
                market: self.market,
                obligation,
                quote_mint: self.usdc,
                liquidity_vault: self.liquidity,
                payer_token,
                token_program: spl_token::ID,
            },
            ix::Repay { amount },
        );
        self.send(&[i], &[payer])
    }

    pub fn repay_with_collateral(&mut self, u: &User, slot: usize, amount: u64, min_repay: u64) -> Result<(), String> {
        let i = self.with_feeds(Env::ix(
            acc::RepayWithCollateral { owner: u.key.pubkey(), market: self.market, obligation: u.obligation },
            ix::RepayWithCollateral { slot: slot as u8, collateral_amount: amount, min_repay },
        ));
        self.send(&[i], &[&u.key])
    }

    /// A liquidator with USDC and an empty account for `slot`'s collateral.
    pub fn liquidator(&mut self, slot: usize) -> (Keypair, Pubkey, Pubkey) {
        let k = Keypair::new();
        self.svm.airdrop(&k.pubkey(), 10_000_000_000).unwrap();
        let usdc = self.token_account(spl_token::ID, self.usdc, &k.pubkey(), 1_000_000 * USDC);
        let coll = self.token_account(spl_token_2022::ID, self.mints[slot], &k.pubkey(), 0);
        (k, usdc, coll)
    }

    pub fn liquidate(&mut self, liq: &Keypair, liq_usdc: Pubkey, liq_coll: Pubkey, obligation: Pubkey, slot: usize, amount: u64) -> Result<(), String> {
        let i = self.with_feeds(Env::ix(
            acc::Liquidate {
                liquidator: liq.pubkey(),
                market: self.market,
                obligation,
                collateral_mint: self.mints[slot],
                collateral_vault: self.vault(slot),
                liquidator_collateral: liq_coll,
                quote_mint: self.usdc,
                liquidity_vault: self.liquidity,
                liquidator_quote: liq_usdc,
                collateral_token_program: spl_token_2022::ID,
                quote_token_program: spl_token::ID,
            },
            ix::Liquidate { slot: slot as u8, repay_amount: amount },
        ));
        self.send(&[i], &[liq])
    }
}

pub struct User {
    pub key: Keypair,
    pub coll: Vec<Pubkey>,
    pub usdc: Pubkey,
    pub obligation: Pubkey,
}
