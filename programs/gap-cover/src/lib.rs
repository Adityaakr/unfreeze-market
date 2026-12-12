//! Unfreeze gap cover.
//!
//! Underwriters pool USDC. A series covers one stock over one weekend freeze:
//! the reference close is the lending oracle's price at Friday 20:00 ET, the
//! settlement price is the same oracle's first price at or after Monday 09:30
//! ET. A policy pays N * min(max(drop - K, 0), W), where drop is the fall from
//! reference close to settlement. Every policy reserves its maximum payout
//! N * W at purchase, so the pool is always fully collateralised, and each
//! stock has its own exposure cap.
//!
//! Premiums are priced off chain and signed by the pool's quote key; buy_cover
//! verifies that signature through the Ed25519 precompile before taking the
//! premium. On devnet the settler key posts the mainnet oracle's prices
//! (stated trust); production would read the feed account on chain.

use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

pub mod error;
pub mod quote;
pub mod state;

use error::CoverError;
pub use quote::BuyCoverArgs;
use state::*;

declare_id!("8drrAqAg5nXsNYAXkKJVdbE9ac82wNQsaQz5rZuvXXYc");

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct InitPoolArgs {
    pub settler: Pubkey,
    pub quote_signer: Pubkey,
    pub lockup_secs: i64,
    pub claim_window_secs: i64,
}

#[program]
pub mod gap_cover {
    use super::*;

    pub fn init_pool(ctx: Context<InitPool>, args: InitPoolArgs) -> Result<()> {
        require!(args.lockup_secs >= 0 && args.claim_window_secs >= 0, CoverError::BadSchedule);
        let p = &mut ctx.accounts.pool;
        p.admin = ctx.accounts.admin.key();
        p.settler = args.settler;
        p.quote_signer = args.quote_signer;
        p.usdc_mint = ctx.accounts.usdc_mint.key();
        p.vault = ctx.accounts.vault.key();
        p.capital = 0;
        p.total_shares = 0;
        p.locked = 0;
        p.active_series = 0;
        p.lockup_secs = args.lockup_secs;
        p.claim_window_secs = args.claim_window_secs;
        p.caps = [StockCap::default(); MAX_STOCKS];
        p.bump = ctx.bumps.pool;
        p.vault_bump = ctx.bumps.vault;
        Ok(())
    }

    /// Rotate the settler and quote-signer keys.
    pub fn set_roles(ctx: Context<AdminOnly>, settler: Pubkey, quote_signer: Pubkey) -> Result<()> {
        let p = &mut ctx.accounts.pool;
        p.settler = settler;
        p.quote_signer = quote_signer;
        Ok(())
    }

    /// List a stock or change its exposure cap. A cap below current exposure
    /// only stops new sales.
    pub fn set_stock_cap(ctx: Context<AdminOnly>, stock: Stock, cap: u64) -> Result<()> {
        require!(stock != [0u8; 8], CoverError::StockNotListed);
        let p = &mut ctx.accounts.pool;
        let i = match p.cap_index(&stock) {
            Some(i) => i,
            None => p
                .caps
                .iter()
                .position(|c| c.stock == [0u8; 8])
                .ok_or(error!(CoverError::CapTableFull))?,
        };
        p.caps[i].stock = stock;
        p.caps[i].cap = cap;
        Ok(())
    }

    pub fn deposit(ctx: Context<Deposit>, amount: u64) -> Result<()> {
        require!(amount > 0, CoverError::ZeroAmount);
        require!(ctx.accounts.pool.active_series == 0, CoverError::DepositsClosed);
        let now = Clock::get()?.unix_timestamp;
        let shares = ctx.accounts.pool.shares_for_deposit(amount)?;
        require!(shares > 0, CoverError::ZeroAmount);
        token::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.source.to_account_info(),
                    mint: ctx.accounts.usdc_mint.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.owner.to_account_info(),
                },
            ),
            amount,
            ctx.accounts.usdc_mint.decimals,
        )?;
        let p = &mut ctx.accounts.pool;
        p.capital = p.capital.checked_add(amount).ok_or(CoverError::Overflow)?;
        p.total_shares = p.total_shares.checked_add(shares).ok_or(CoverError::Overflow)?;
        let lockup_end = now.checked_add(p.lockup_secs).ok_or(CoverError::Overflow)?;
        let pos = &mut ctx.accounts.position;
        if pos.owner == Pubkey::default() {
            pos.pool = p.key();
            pos.owner = ctx.accounts.owner.key();
            pos.bump = ctx.bumps.position;
        }
        pos.shares = pos.shares.checked_add(shares).ok_or(CoverError::Overflow)?;
        pos.lockup_end = lockup_end;
        emit!(Deposited { pool: p.key(), owner: pos.owner, amount, shares });
        Ok(())
    }

    pub fn withdraw(ctx: Context<Withdraw>, shares: u64) -> Result<()> {
        require!(shares > 0, CoverError::ZeroAmount);
        let now = Clock::get()?.unix_timestamp;
        let pos = &ctx.accounts.position;
        require!(pos.shares >= shares, CoverError::InsufficientShares);
        require!(now >= pos.lockup_end, CoverError::LockedUp);
        let p = &ctx.accounts.pool;
        require!(p.active_series == 0, CoverError::SeriesFrozen);
        let amount = p.amount_for_shares(shares)?;
        require!(amount <= p.free_capital(), CoverError::CapitalLocked);
        pay_from_vault(
            &ctx.accounts.token_program,
            &ctx.accounts.vault,
            &ctx.accounts.usdc_mint,
            ctx.accounts.destination.to_account_info(),
            &ctx.accounts.pool,
            amount,
        )?;
        let p = &mut ctx.accounts.pool;
        p.capital -= amount;
        p.total_shares -= shares;
        let pos = &mut ctx.accounts.position;
        pos.shares -= shares;
        emit!(Withdrawn { pool: p.key(), owner: pos.owner, amount, shares });
        Ok(())
    }

    pub fn open_series(ctx: Context<OpenSeries>, stock: Stock, freeze_ts: i64, settle_ts: i64) -> Result<()> {
        require!(settle_ts > freeze_ts, CoverError::BadSchedule);
        require!(ctx.accounts.pool.cap_index(&stock).is_some(), CoverError::StockNotListed);
        let s = &mut ctx.accounts.series;
        s.pool = ctx.accounts.pool.key();
        s.stock = stock;
        s.freeze_ts = freeze_ts;
        s.settle_ts = settle_ts;
        s.reference_close = 0;
        s.settlement_price = 0;
        s.status = SeriesStatus::Open;
        s.settled_at = 0;
        s.policies = 0;
        s.total_notional = 0;
        s.total_premium = 0;
        s.locked = 0;
        s.paid = 0;
        s.bump = ctx.bumps.series;
        emit!(SeriesOpened { pool: s.pool, series: s.key(), stock, freeze_ts, settle_ts });
        Ok(())
    }

    /// Record the oracle's price at the freeze. Blocks withdrawals until settled.
    pub fn mark_freeze(ctx: Context<Settle>, reference_close: u64) -> Result<()> {
        require!(reference_close > 0, CoverError::ZeroPrice);
        let now = Clock::get()?.unix_timestamp;
        let s = &mut ctx.accounts.series;
        require!(s.status == SeriesStatus::Open, CoverError::WrongSeriesState);
        require!(now >= s.freeze_ts, CoverError::TooEarly);
        require!(now < s.settle_ts, CoverError::TooLate);
        s.reference_close = reference_close;
        s.status = SeriesStatus::Frozen;
        let p = &mut ctx.accounts.pool;
        p.active_series = p.active_series.checked_add(1).ok_or(CoverError::Overflow)?;
        emit!(SeriesFrozen { series: s.key(), reference_close });
        Ok(())
    }

    /// Record the oracle's first price at or after the open.
    pub fn settle_series(ctx: Context<Settle>, settlement_price: u64) -> Result<()> {
        require!(settlement_price > 0, CoverError::ZeroPrice);
        let now = Clock::get()?.unix_timestamp;
        let s = &mut ctx.accounts.series;
        require!(s.status == SeriesStatus::Frozen, CoverError::WrongSeriesState);
        require!(now >= s.settle_ts, CoverError::TooEarly);
        s.settlement_price = settlement_price;
        s.status = SeriesStatus::Settled;
        s.settled_at = now;
        let p = &mut ctx.accounts.pool;
        if s.locked == 0 {
            // Nothing left to resolve; otherwise the last claim or expire releases it.
            p.active_series = p.active_series.saturating_sub(1);
        }
        emit!(SeriesSettled {
            series: s.key(),
            reference_close: s.reference_close,
            settlement_price,
            drop_ppb: s.drop_ppb(),
        });
        Ok(())
    }

    /// Escape hatch when the settler never acts: two days after the settlement
    /// time the admin can void an open or frozen series. Its policies then
    /// claim their premium back and the pool unlocks.
    pub fn void_series(ctx: Context<VoidSeries>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let s = &mut ctx.accounts.series;
        require!(
            s.status == SeriesStatus::Open || s.status == SeriesStatus::Frozen,
            CoverError::WrongSeriesState
        );
        let grace_end = s.settle_ts.checked_add(VOID_GRACE_SECS).ok_or(CoverError::Overflow)?;
        require!(now >= grace_end, CoverError::VoidTooEarly);
        let p = &mut ctx.accounts.pool;
        if s.status == SeriesStatus::Open {
            p.active_series = p.active_series.checked_add(1).ok_or(CoverError::Overflow)?;
        }
        s.status = SeriesStatus::Void;
        s.settled_at = now;
        if s.locked == 0 {
            p.active_series = p.active_series.saturating_sub(1);
        }
        emit!(SeriesVoided { series: s.key() });
        Ok(())
    }

    pub fn buy_cover(ctx: Context<BuyCover>, args: BuyCoverArgs) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        require!(args.notional > 0, CoverError::ZeroAmount);
        require!(
            args.strike_bps <= BPS as u16
                && args.width_bps > 0
                && args.strike_bps as u64 + args.width_bps as u64 <= BPS,
            CoverError::BadTerms
        );
        require!(now <= args.expiry, CoverError::QuoteExpired);
        let series = &ctx.accounts.series;
        require!(
            series.status == SeriesStatus::Open || series.status == SeriesStatus::Frozen,
            CoverError::SalesClosed
        );
        require!(ctx.accounts.pool.total_shares > 0, CoverError::EmptyPool);
        require!(now < series.settle_ts, CoverError::SalesClosed);

        let msg = quote::quote_message(
            &crate::ID,
            &ctx.accounts.pool.key(),
            &series.key(),
            &ctx.accounts.buyer.key(),
            &series.stock,
            &args,
        );
        quote::verify_prior_ed25519(
            &ctx.accounts.instructions.to_account_info(),
            &ctx.accounts.pool.quote_signer,
            &msg,
        )?;

        let max_payout = state::max_payout(args.notional, args.width_bps)?;
        let stock = series.stock;
        {
            let p = &ctx.accounts.pool;
            let i = p.cap_index(&stock).ok_or(error!(CoverError::StockNotListed))?;
            let c = &p.caps[i];
            let exposure = c.exposure.checked_add(max_payout).ok_or(CoverError::Overflow)?;
            require!(exposure <= c.cap, CoverError::OverStockCap);
            let locked = p.locked.checked_add(max_payout).ok_or(CoverError::Overflow)?;
            let capital = p.capital.checked_add(args.premium).ok_or(CoverError::Overflow)?;
            require!(locked <= capital, CoverError::OverCapacity);
        }

        if args.premium > 0 {
            token::transfer_checked(
                CpiContext::new(
                    ctx.accounts.token_program.key(),
                    TransferChecked {
                        from: ctx.accounts.source.to_account_info(),
                        mint: ctx.accounts.usdc_mint.to_account_info(),
                        to: ctx.accounts.vault.to_account_info(),
                        authority: ctx.accounts.buyer.to_account_info(),
                    },
                ),
                args.premium,
                ctx.accounts.usdc_mint.decimals,
            )?;
        }

        let p = &mut ctx.accounts.pool;
        let i = p.cap_index(&stock).ok_or(error!(CoverError::StockNotListed))?;
        p.caps[i].exposure += max_payout;
        p.locked += max_payout;
        p.capital += args.premium;

        let s = &mut ctx.accounts.series;
        s.policies = s.policies.checked_add(1).ok_or(CoverError::Overflow)?;
        s.total_notional = s.total_notional.checked_add(args.notional).ok_or(CoverError::Overflow)?;
        s.total_premium = s.total_premium.checked_add(args.premium).ok_or(CoverError::Overflow)?;
        s.locked = s.locked.checked_add(max_payout).ok_or(CoverError::Overflow)?;

        let pol = &mut ctx.accounts.policy;
        pol.pool = p.key();
        pol.series = s.key();
        pol.buyer = ctx.accounts.buyer.key();
        pol.nonce = args.nonce;
        pol.notional = args.notional;
        pol.strike_bps = args.strike_bps;
        pol.width_bps = args.width_bps;
        pol.premium = args.premium;
        pol.max_payout = max_payout;
        pol.claimed = false;
        pol.payout = 0;
        pol.bought_at = now;
        pol.bump = ctx.bumps.policy;
        emit!(CoverBought {
            policy: pol.key(),
            series: s.key(),
            buyer: pol.buyer,
            notional: args.notional,
            strike_bps: args.strike_bps,
            width_bps: args.width_bps,
            premium: args.premium,
            max_payout,
        });
        Ok(())
    }

    /// Pay a settled policy into a token account of its buyer. Anyone may send
    /// it (the keeper does, right after settlement), so payouts and the pool's
    /// unlock do not wait on buyers.
    pub fn claim(ctx: Context<Claim>) -> Result<()> {
        let s = &ctx.accounts.series;
        require!(
            s.status == SeriesStatus::Settled || s.status == SeriesStatus::Void,
            CoverError::WrongSeriesState
        );
        let pol = &ctx.accounts.policy;
        require!(!pol.claimed, CoverError::AlreadyClaimed);
        let amount = pol.payout_for(s);
        require!(amount > 0, CoverError::NothingToClaim);
        let max = pol.max_payout;
        pay_from_vault(
            &ctx.accounts.token_program,
            &ctx.accounts.vault,
            &ctx.accounts.usdc_mint,
            ctx.accounts.destination.to_account_info(),
            &ctx.accounts.pool,
            amount,
        )?;
        release(&mut ctx.accounts.pool, &mut ctx.accounts.series, max)?;
        let p = &mut ctx.accounts.pool;
        p.capital = p.capital.checked_sub(amount).ok_or(CoverError::Overflow)?;
        let s = &mut ctx.accounts.series;
        s.paid = s.paid.checked_add(amount).ok_or(CoverError::Overflow)?;
        let pol = &mut ctx.accounts.policy;
        pol.claimed = true;
        pol.payout = amount;
        emit!(Claimed { policy: pol.key(), buyer: pol.buyer, amount });
        Ok(())
    }

    /// Close a policy after settlement and return its rent to the buyer. An
    /// in-the-money policy that was never claimed can be expired only after the
    /// claim window; its reserve then returns to underwriters.
    pub fn expire(ctx: Context<Expire>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let s = &ctx.accounts.series;
        require!(
            s.status == SeriesStatus::Settled || s.status == SeriesStatus::Void,
            CoverError::WrongSeriesState
        );
        let pol = &ctx.accounts.policy;
        if !pol.claimed {
            if pol.payout_for(s) > 0 {
                let window_end = s
                    .settled_at
                    .checked_add(ctx.accounts.pool.claim_window_secs)
                    .ok_or(CoverError::Overflow)?;
                require!(now > window_end, CoverError::ClaimWindowOpen);
            }
            let max = pol.max_payout;
            release(&mut ctx.accounts.pool, &mut ctx.accounts.series, max)?;
        }
        emit!(Expired { policy: ctx.accounts.policy.key(), claimed: ctx.accounts.policy.claimed });
        Ok(())
    }
}

fn release(pool: &mut Pool, series: &mut Series, max: u64) -> Result<()> {
    let i = pool.cap_index(&series.stock).ok_or(error!(CoverError::StockNotListed))?;
    pool.caps[i].exposure = pool.caps[i].exposure.saturating_sub(max);
    pool.locked = pool.locked.checked_sub(max).ok_or(CoverError::Overflow)?;
    series.locked = series.locked.checked_sub(max).ok_or(CoverError::Overflow)?;
    if series.locked == 0 {
        // Last open policy of a settled or void series: the pool unlocks.
        pool.active_series = pool.active_series.saturating_sub(1);
    }
    Ok(())
}

fn pay_from_vault<'info>(
    token_program: &Program<'info, Token>,
    vault: &Account<'info, TokenAccount>,
    mint: &Account<'info, Mint>,
    to: AccountInfo<'info>,
    pool: &Account<'info, Pool>,
    amount: u64,
) -> Result<()> {
    let seeds: &[&[u8]] = &[b"pool", pool.usdc_mint.as_ref(), &[pool.bump]];
    token::transfer_checked(
        CpiContext::new_with_signer(
            token_program.key(),
            TransferChecked {
                from: vault.to_account_info(),
                mint: mint.to_account_info(),
                to,
                authority: pool.to_account_info(),
            },
            &[seeds],
        ),
        amount,
        mint.decimals,
    )
}

// ---------------------------------------------------------------------------
// Accounts

#[derive(Accounts)]
pub struct InitPool<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    pub usdc_mint: Box<Account<'info, Mint>>,
    #[account(
        init,
        payer = admin,
        space = 8 + Pool::INIT_SPACE,
        seeds = [b"pool", usdc_mint.key().as_ref()],
        bump,
    )]
    pub pool: Box<Account<'info, Pool>>,
    #[account(
        init,
        payer = admin,
        seeds = [b"vault", pool.key().as_ref()],
        bump,
        token::mint = usdc_mint,
        token::authority = pool,
    )]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()) @ CoverError::NotUpgradeAuthority)]
    pub program: Program<'info, crate::program::GapCover>,
    #[account(constraint = program_data.upgrade_authority_address == Some(admin.key()) @ CoverError::NotUpgradeAuthority)]
    pub program_data: Box<Account<'info, ProgramData>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct VoidSeries<'info> {
    pub admin: Signer<'info>,
    #[account(mut, has_one = admin @ CoverError::NotAdmin)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, has_one = pool)]
    pub series: Box<Account<'info, Series>>,
}

#[derive(Accounts)]
pub struct AdminOnly<'info> {
    pub admin: Signer<'info>,
    #[account(mut, has_one = admin @ CoverError::NotAdmin)]
    pub pool: Box<Account<'info, Pool>>,
}

#[derive(Accounts)]
pub struct Deposit<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut, has_one = usdc_mint, has_one = vault)]
    pub pool: Box<Account<'info, Pool>>,
    pub usdc_mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = usdc_mint, token::authority = owner)]
    pub source: Box<Account<'info, TokenAccount>>,
    #[account(
        init_if_needed,
        payer = owner,
        space = 8 + UnderwriterPosition::INIT_SPACE,
        seeds = [b"position", pool.key().as_ref(), owner.key().as_ref()],
        bump,
    )]
    pub position: Box<Account<'info, UnderwriterPosition>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Withdraw<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = usdc_mint, has_one = vault)]
    pub pool: Box<Account<'info, Pool>>,
    pub usdc_mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = usdc_mint)]
    pub destination: Box<Account<'info, TokenAccount>>,
    #[account(
        mut,
        seeds = [b"position", pool.key().as_ref(), owner.key().as_ref()],
        bump = position.bump,
        has_one = owner,
        has_one = pool,
    )]
    pub position: Box<Account<'info, UnderwriterPosition>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
#[instruction(stock: Stock, freeze_ts: i64)]
pub struct OpenSeries<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(has_one = admin @ CoverError::NotAdmin)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(
        init,
        payer = admin,
        space = 8 + Series::INIT_SPACE,
        seeds = [b"series", pool.key().as_ref(), stock.as_ref(), &freeze_ts.to_le_bytes()],
        bump,
    )]
    pub series: Box<Account<'info, Series>>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Settle<'info> {
    pub settler: Signer<'info>,
    #[account(mut, has_one = settler @ CoverError::NotSettler)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, has_one = pool)]
    pub series: Box<Account<'info, Series>>,
}

#[derive(Accounts)]
#[instruction(args: BuyCoverArgs)]
pub struct BuyCover<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,
    #[account(mut, has_one = usdc_mint, has_one = vault)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, has_one = pool)]
    pub series: Box<Account<'info, Series>>,
    #[account(
        init,
        payer = buyer,
        space = 8 + Policy::INIT_SPACE,
        seeds = [b"policy", series.key().as_ref(), buyer.key().as_ref(), &args.nonce.to_le_bytes()],
        bump,
    )]
    pub policy: Box<Account<'info, Policy>>,
    pub usdc_mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = usdc_mint, token::authority = buyer)]
    pub source: Box<Account<'info, TokenAccount>>,
    /// CHECK: the instructions sysvar, address-checked.
    #[account(address = solana_instructions_sysvar::ID)]
    pub instructions: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Claim<'info> {
    pub claimer: Signer<'info>,
    #[account(mut, has_one = usdc_mint, has_one = vault)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, has_one = pool)]
    pub series: Box<Account<'info, Series>>,
    #[account(mut, has_one = pool, has_one = series)]
    pub policy: Box<Account<'info, Policy>>,
    pub usdc_mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(
        mut,
        token::mint = usdc_mint,
        constraint = destination.owner == policy.buyer @ CoverError::WrongDestination,
    )]
    pub destination: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Expire<'info> {
    #[account(mut)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, has_one = pool)]
    pub series: Box<Account<'info, Series>>,
    #[account(mut, close = buyer, has_one = pool, has_one = series, has_one = buyer)]
    pub policy: Box<Account<'info, Policy>>,
    /// CHECK: receives the policy's rent; must be the policy's buyer.
    #[account(mut)]
    pub buyer: UncheckedAccount<'info>,
}

// ---------------------------------------------------------------------------
// Events

#[event]
pub struct Deposited {
    pub pool: Pubkey,
    pub owner: Pubkey,
    pub amount: u64,
    pub shares: u64,
}

#[event]
pub struct Withdrawn {
    pub pool: Pubkey,
    pub owner: Pubkey,
    pub amount: u64,
    pub shares: u64,
}

#[event]
pub struct SeriesOpened {
    pub pool: Pubkey,
    pub series: Pubkey,
    pub stock: Stock,
    pub freeze_ts: i64,
    pub settle_ts: i64,
}

#[event]
pub struct SeriesFrozen {
    pub series: Pubkey,
    pub reference_close: u64,
}

#[event]
pub struct SeriesSettled {
    pub series: Pubkey,
    pub reference_close: u64,
    pub settlement_price: u64,
    pub drop_ppb: u64,
}

#[event]
pub struct SeriesVoided {
    pub series: Pubkey,
}

#[event]
pub struct CoverBought {
    pub policy: Pubkey,
    pub series: Pubkey,
    pub buyer: Pubkey,
    pub notional: u64,
    pub strike_bps: u16,
    pub width_bps: u16,
    pub premium: u64,
    pub max_payout: u64,
}

#[event]
pub struct Claimed {
    pub policy: Pubkey,
    pub buyer: Pubkey,
    pub amount: u64,
}

#[event]
pub struct Expired {
    pub policy: Pubkey,
    pub claimed: bool,
}
