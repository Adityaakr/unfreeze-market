//! Unfreeze replica lending (devnet).
//!
//! A small stock-backed lending market that mirrors a real one (Kamino xStocks or
//! Jupiter Lend) so the whole Unfreeze flow can run with real signed transactions
//! on devnet: deposit replica xStock collateral (Token-2022, Scaled UI multiplier),
//! borrow replica USDC, repay, add collateral, repay with collateral, and get
//! liquidated when the oracle moves.
//!
//! The oracle is a PriceFeed account per collateral mint that a keeper posts. On
//! devnet the keeper mirrors the mainnet lending market's own oracle, so it holds
//! Friday's price over the weekend and jumps at the unfreeze exactly when the real
//! market does. LTV, liquidation threshold, bonus and close factor are copied from
//! the real reserve or vault.
//!
//! Health = sum(collateral value x liquidation threshold) / debt, liquidatable below 1,
//! the same definition the engine and the Position screen use.

use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

pub mod error;
pub mod state;

use error::LendError;
use state::*;

declare_id!("CSdZJzEJibe3vGANmYAtY8YPECTbAk6o7CgfcHCxVb7h");

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct MarketParams {
    pub keeper: Pubkey,
    pub close_factor_bps: u16,
    pub borrow_rate_bps: u16,
    pub swap_fee_bps: u16,
    pub max_price_age_secs: i64,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct ReserveParams {
    pub ltv_bps: u16,
    pub liq_threshold_bps: u16,
    pub liq_bonus_bps: u16,
}

#[program]
pub mod replica_lending {
    use super::*;

    pub fn init_market(ctx: Context<InitMarket>, id: u8, protocol: Protocol, params: MarketParams) -> Result<()> {
        check_market_params(&params)?;
        let m = &mut ctx.accounts.market;
        m.admin = ctx.accounts.admin.key();
        m.id = id;
        m.protocol = protocol;
        m.quote_mint = ctx.accounts.quote_mint.key();
        m.quote_decimals = ctx.accounts.quote_mint.decimals;
        m.liquidity_vault = ctx.accounts.liquidity_vault.key();
        m.quote_token_program = ctx.accounts.quote_token_program.key();
        m.total_debt = 0;
        m.reserves = [Reserve::default(); MAX_RESERVES];
        m.bump = ctx.bumps.market;
        apply_market_params(m, &params);
        Ok(())
    }

    pub fn set_market(ctx: Context<AdminMarket>, params: MarketParams) -> Result<()> {
        check_market_params(&params)?;
        apply_market_params(&mut ctx.accounts.market, &params);
        Ok(())
    }

    /// List a collateral mint in an empty slot, with its oracle feed and vault.
    pub fn add_reserve(
        ctx: Context<AddReserve>,
        slot: u8,
        symbol: [u8; 8],
        params: ReserveParams,
        price: u64,
    ) -> Result<()> {
        check_reserve_params(&params)?;
        require!(price > 0, LendError::ZeroPrice);
        let now = Clock::get()?.unix_timestamp;
        let market_key = ctx.accounts.market.key();
        let m = &mut ctx.accounts.market;
        let r = m.reserves.get_mut(slot as usize).ok_or(error!(LendError::BadReserve))?;
        require!(r.is_empty(), LendError::ReserveTaken);
        *r = Reserve {
            mint: ctx.accounts.mint.key(),
            feed: ctx.accounts.feed.key(),
            vault: ctx.accounts.vault.key(),
            token_program: ctx.accounts.token_program.key(),
            symbol,
            decimals: ctx.accounts.mint.decimals,
            ltv_bps: params.ltv_bps,
            liq_threshold_bps: params.liq_threshold_bps,
            liq_bonus_bps: params.liq_bonus_bps,
            deposited: 0,
        };
        let f = &mut ctx.accounts.feed;
        f.market = market_key;
        f.mint = ctx.accounts.mint.key();
        f.price = price;
        f.publish_ts = now;
        f.last_change_ts = now;
        f.market_open = true;
        f.bump = ctx.bumps.feed;
        Ok(())
    }

    pub fn set_reserve(ctx: Context<AdminMarket>, slot: u8, params: ReserveParams) -> Result<()> {
        check_reserve_params(&params)?;
        let m = &mut ctx.accounts.market;
        let r = m.reserves.get_mut(slot as usize).ok_or(error!(LendError::BadReserve))?;
        require!(!r.is_empty(), LendError::BadReserve);
        r.ltv_bps = params.ltv_bps;
        r.liq_threshold_bps = params.liq_threshold_bps;
        r.liq_bonus_bps = params.liq_bonus_bps;
        Ok(())
    }

    /// Keeper posts the source oracle's price. An unchanged price keeps last_change_ts:
    /// that is how a weekend freeze shows on chain. `source_change_ts` (0 = unknown) is when
    /// the source oracle's price last changed, so a mirror started mid-freeze shows the freeze.
    pub fn post_price(ctx: Context<PostPrice>, price: u64, market_open: bool, source_change_ts: i64) -> Result<()> {
        require!(price > 0, LendError::ZeroPrice);
        let now = Clock::get()?.unix_timestamp;
        let f = &mut ctx.accounts.feed;
        if f.price != price {
            f.last_change_ts = now;
            emit!(PriceChanged { feed: f.key(), old: f.price, new: price, ts: now });
        }
        if source_change_ts > 0 {
            f.last_change_ts = source_change_ts.min(now);
        }
        f.price = price;
        f.publish_ts = now;
        f.market_open = market_open;
        Ok(())
    }

    pub fn init_obligation(ctx: Context<InitObligation>, seed: u8) -> Result<()> {
        let o = &mut ctx.accounts.obligation;
        o.market = ctx.accounts.market.key();
        o.owner = ctx.accounts.owner.key();
        o.seed = seed;
        o.deposits = [0; MAX_RESERVES];
        o.debt = 0;
        o.last_accrual_ts = Clock::get()?.unix_timestamp;
        o.bump = ctx.bumps.obligation;
        Ok(())
    }

    /// Add collateral. Always allowed (it only raises health), frozen oracle or not.
    pub fn deposit(ctx: Context<MoveCollateral>, slot: u8, amount: u64) -> Result<()> {
        require!(amount > 0, LendError::ZeroAmount);
        let r = *ctx.accounts.market.slot(slot)?;
        check_reserve_accounts(&r, &ctx.accounts.mint, &ctx.accounts.vault, &ctx.accounts.token_program)?;
        token_interface::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.user_token.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.owner.to_account_info(),
                },
            ),
            amount,
            r.decimals,
        )?;
        let o = &mut ctx.accounts.obligation;
        o.deposits[slot as usize] = o.deposits[slot as usize].checked_add(amount).ok_or(LendError::Overflow)?;
        let m = &mut ctx.accounts.market;
        m.reserves[slot as usize].deposited =
            m.reserves[slot as usize].deposited.checked_add(amount).ok_or(LendError::Overflow)?;
        emit!(Deposited { obligation: o.key(), slot, amount });
        Ok(())
    }

    /// Take collateral back; the loan must stay within max LTV at oracle prices.
    pub fn withdraw<'info>(ctx: Context<'info, MoveCollateral<'info>>, slot: u8, amount: u64) -> Result<()> {
        require!(amount > 0, LendError::ZeroAmount);
        let now = Clock::get()?.unix_timestamp;
        let r = *ctx.accounts.market.slot(slot)?;
        check_reserve_accounts(&r, &ctx.accounts.mint, &ctx.accounts.vault, &ctx.accounts.token_program)?;
        accrue(&mut ctx.accounts.market, &mut ctx.accounts.obligation, now)?;
        {
            let o = &mut ctx.accounts.obligation;
            require!(o.deposits[slot as usize] >= amount, LendError::InsufficientCollateral);
            o.deposits[slot as usize] -= amount;
        }
        let lim = limits(&ctx.accounts.market, &ctx.accounts.obligation, ctx.remaining_accounts, now, true)?;
        require!(lim.debt <= lim.borrow, LendError::BorrowLimit);
        let m = &ctx.accounts.market;
        let seeds: &[&[u8]] = &[b"market", m.admin.as_ref(), &[m.id], &[m.bump]];
        token_interface::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.vault.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.user_token.to_account_info(),
                    authority: ctx.accounts.market.to_account_info(),
                },
                &[seeds],
            ),
            amount,
            r.decimals,
        )?;
        let m = &mut ctx.accounts.market;
        m.reserves[slot as usize].deposited = m.reserves[slot as usize].deposited.saturating_sub(amount);
        emit!(Withdrawn { obligation: ctx.accounts.obligation.key(), slot, amount });
        Ok(())
    }

    /// Borrow the quote token up to max LTV at oracle prices. Like the real markets,
    /// this is allowed while the oracle is frozen: the stale-price borrowing risk.
    pub fn borrow<'info>(ctx: Context<'info, MoveDebt<'info>>, amount: u64) -> Result<()> {
        require!(amount > 0, LendError::ZeroAmount);
        let now = Clock::get()?.unix_timestamp;
        check_quote_accounts(&ctx.accounts.market, &ctx.accounts.quote_mint, &ctx.accounts.liquidity_vault, &ctx.accounts.token_program)?;
        require!(ctx.accounts.liquidity_vault.amount >= amount, LendError::InsufficientLiquidity);
        accrue(&mut ctx.accounts.market, &mut ctx.accounts.obligation, now)?;
        ctx.accounts.obligation.debt = ctx.accounts.obligation.debt.checked_add(amount).ok_or(LendError::Overflow)?;
        let lim = limits(&ctx.accounts.market, &ctx.accounts.obligation, ctx.remaining_accounts, now, true)?;
        require!(lim.debt <= lim.borrow, LendError::BorrowLimit);
        let m = &ctx.accounts.market;
        let seeds: &[&[u8]] = &[b"market", m.admin.as_ref(), &[m.id], &[m.bump]];
        token_interface::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.liquidity_vault.to_account_info(),
                    mint: ctx.accounts.quote_mint.to_account_info(),
                    to: ctx.accounts.user_token.to_account_info(),
                    authority: ctx.accounts.market.to_account_info(),
                },
                &[seeds],
            ),
            amount,
            m.quote_decimals,
        )?;
        let m = &mut ctx.accounts.market;
        m.total_debt = m.total_debt.checked_add(amount).ok_or(LendError::Overflow)?;
        emit!(Borrowed { obligation: ctx.accounts.obligation.key(), amount });
        Ok(())
    }

    /// Repay from the signer's wallet (anyone may repay any obligation). Capped at the debt.
    pub fn repay(ctx: Context<Repay>, amount: u64) -> Result<()> {
        require!(amount > 0, LendError::ZeroAmount);
        let now = Clock::get()?.unix_timestamp;
        check_quote_accounts(&ctx.accounts.market, &ctx.accounts.quote_mint, &ctx.accounts.liquidity_vault, &ctx.accounts.token_program)?;
        accrue(&mut ctx.accounts.market, &mut ctx.accounts.obligation, now)?;
        let pay = amount.min(ctx.accounts.obligation.debt);
        require!(pay > 0, LendError::NoDebt);
        token_interface::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.payer_token.to_account_info(),
                    mint: ctx.accounts.quote_mint.to_account_info(),
                    to: ctx.accounts.liquidity_vault.to_account_info(),
                    authority: ctx.accounts.payer.to_account_info(),
                },
            ),
            pay,
            ctx.accounts.market.quote_decimals,
        )?;
        ctx.accounts.obligation.debt -= pay;
        let m = &mut ctx.accounts.market;
        m.total_debt = m.total_debt.saturating_sub(pay);
        emit!(Repaid { obligation: ctx.accounts.obligation.key(), amount: pay });
        Ok(())
    }

    /// Replica of a flash repay-with-collateral: the market takes `collateral_amount`
    /// at the oracle price less the swap fee and cancels that much debt. Health must not fall.
    pub fn repay_with_collateral<'info>(
        ctx: Context<'info, RepayWithCollateral<'info>>,
        slot: u8,
        collateral_amount: u64,
        min_repay: u64,
    ) -> Result<()> {
        require!(collateral_amount > 0, LendError::ZeroAmount);
        let now = Clock::get()?.unix_timestamp;
        let r = *ctx.accounts.market.slot(slot)?;
        accrue(&mut ctx.accounts.market, &mut ctx.accounts.obligation, now)?;
        require!(ctx.accounts.obligation.debt > 0, LendError::NoDebt);
        require!(
            ctx.accounts.obligation.deposits[slot as usize] >= collateral_amount,
            LendError::InsufficientCollateral
        );
        let before = limits(&ctx.accounts.market, &ctx.accounts.obligation, ctx.remaining_accounts, now, true)?;
        let price = before.prices[slot as usize];
        let m = &ctx.accounts.market;
        let gross_e8 = value_e8(collateral_amount, r.decimals, price)?;
        let net_e8 = mul_div(gross_e8, BPS - m.swap_fee_bps as u128, BPS)?;
        let net = u64::try_from(mul_div(net_e8, 10u128.pow(m.quote_decimals as u32), PRICE_SCALE)?)
            .map_err(|_| error!(LendError::Overflow))?;
        let o = &mut ctx.accounts.obligation;
        let pay = net.min(o.debt);
        require!(pay >= min_repay && pay > 0, LendError::Slippage);
        // Only the collateral that pays debt is taken; a full repay leaves the rest deposited.
        let used = if pay < net {
            // Rounded up: the market never gives away a raw unit.
            let n = (collateral_amount as u128).checked_mul(pay as u128).ok_or(LendError::Overflow)?;
            u64::try_from(n.div_ceil(net as u128)).map_err(|_| error!(LendError::Overflow))?
        } else {
            collateral_amount
        };
        o.deposits[slot as usize] -= used;
        o.debt -= pay;
        let after = limits(&ctx.accounts.market, &ctx.accounts.obligation, ctx.remaining_accounts, now, true)?;
        // Health compares cross-multiplied: liq_after / debt_after >= liq_before / debt_before.
        if after.debt > 0 {
            require!(
                after.liquidation.checked_mul(before.debt).ok_or(LendError::Overflow)?
                    >= before.liquidation.checked_mul(after.debt).ok_or(LendError::Overflow)?,
                LendError::HealthWouldFall
            );
        }
        let m = &mut ctx.accounts.market;
        m.reserves[slot as usize].deposited = m.reserves[slot as usize].deposited.saturating_sub(used);
        m.total_debt = m.total_debt.saturating_sub(pay);
        emit!(RepaidWithCollateral { obligation: ctx.accounts.obligation.key(), slot, collateral: used, repaid: pay });
        Ok(())
    }

    /// Anyone may liquidate an obligation whose health is below 1: repay up to the close
    /// factor of the debt and receive that value plus the bonus in collateral.
    pub fn liquidate<'info>(ctx: Context<'info, Liquidate<'info>>, slot: u8, repay_amount: u64) -> Result<()> {
        require!(repay_amount > 0, LendError::ZeroAmount);
        let now = Clock::get()?.unix_timestamp;
        let r = *ctx.accounts.market.slot(slot)?;
        check_reserve_accounts(&r, &ctx.accounts.collateral_mint, &ctx.accounts.collateral_vault, &ctx.accounts.collateral_token_program)?;
        check_quote_accounts(&ctx.accounts.market, &ctx.accounts.quote_mint, &ctx.accounts.liquidity_vault, &ctx.accounts.quote_token_program)?;
        accrue(&mut ctx.accounts.market, &mut ctx.accounts.obligation, now)?;
        let lim = limits(&ctx.accounts.market, &ctx.accounts.obligation, ctx.remaining_accounts, now, true)?;
        require!(lim.debt > lim.liquidation, LendError::Healthy);
        let m = &ctx.accounts.market;
        let o = &ctx.accounts.obligation;
        let one = 10u64.pow(m.quote_decimals as u32);
        let max = mul_div(o.debt as u128, m.close_factor_bps as u128, BPS)? as u64;
        // Dust rule: a remainder under one quote unit may be closed in full.
        let max = if o.debt.saturating_sub(max) < one { o.debt } else { max };
        require!(repay_amount <= max, LendError::CloseFactor);
        let price = lim.prices[slot as usize];
        let bonus = BPS + r.liq_bonus_bps as u128;
        let pow = 10u128.pow(r.decimals as u32);
        let mut repay = repay_amount;
        let mut seize = mul_div(mul_div(debt_e8(repay, m.quote_decimals), bonus, BPS)?, pow, price as u128)?;
        let held = o.deposits[slot as usize] as u128;
        if seize > held {
            // Not enough of this collateral: seize it all and repay only what it covers.
            seize = held;
            let covered_e8 = mul_div(value_e8(held as u64, r.decimals, price)?, BPS, bonus)?;
            repay = u64::try_from(mul_div(covered_e8, one as u128, PRICE_SCALE)?).map_err(|_| error!(LendError::Overflow))?;
        }
        require!(seize > 0 && repay > 0, LendError::InsufficientCollateral);
        let seize = seize as u64;
        token_interface::transfer_checked(
            CpiContext::new(
                ctx.accounts.quote_token_program.key(),
                TransferChecked {
                    from: ctx.accounts.liquidator_quote.to_account_info(),
                    mint: ctx.accounts.quote_mint.to_account_info(),
                    to: ctx.accounts.liquidity_vault.to_account_info(),
                    authority: ctx.accounts.liquidator.to_account_info(),
                },
            ),
            repay,
            m.quote_decimals,
        )?;
        let seeds: &[&[u8]] = &[b"market", m.admin.as_ref(), &[m.id], &[m.bump]];
        token_interface::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.collateral_token_program.key(),
                TransferChecked {
                    from: ctx.accounts.collateral_vault.to_account_info(),
                    mint: ctx.accounts.collateral_mint.to_account_info(),
                    to: ctx.accounts.liquidator_collateral.to_account_info(),
                    authority: ctx.accounts.market.to_account_info(),
                },
                &[seeds],
            ),
            seize,
            r.decimals,
        )?;
        let o = &mut ctx.accounts.obligation;
        o.debt -= repay;
        o.deposits[slot as usize] -= seize;
        let m = &mut ctx.accounts.market;
        m.total_debt = m.total_debt.saturating_sub(repay);
        m.reserves[slot as usize].deposited = m.reserves[slot as usize].deposited.saturating_sub(seize);
        emit!(Liquidated {
            obligation: o.key(),
            liquidator: ctx.accounts.liquidator.key(),
            slot,
            repaid: repay,
            seized: seize,
            price,
        });
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// Helpers

fn check_market_params(p: &MarketParams) -> Result<()> {
    require!(
        p.close_factor_bps > 0 && p.close_factor_bps as u128 <= BPS && (p.swap_fee_bps as u128) < BPS && p.max_price_age_secs > 0,
        LendError::BadRiskParams
    );
    Ok(())
}

fn apply_market_params(m: &mut Market, p: &MarketParams) {
    m.keeper = p.keeper;
    m.close_factor_bps = p.close_factor_bps;
    m.borrow_rate_bps = p.borrow_rate_bps;
    m.swap_fee_bps = p.swap_fee_bps;
    m.max_price_age_secs = p.max_price_age_secs;
}

fn check_reserve_params(p: &ReserveParams) -> Result<()> {
    require!(
        p.ltv_bps > 0 && p.liq_threshold_bps >= p.ltv_bps && (p.liq_threshold_bps as u128) < BPS && (p.liq_bonus_bps as u128) < BPS,
        LendError::BadRiskParams
    );
    Ok(())
}

fn check_reserve_accounts(
    r: &Reserve,
    mint: &InterfaceAccount<Mint>,
    vault: &InterfaceAccount<TokenAccount>,
    program: &Interface<TokenInterface>,
) -> Result<()> {
    require!(
        mint.key() == r.mint && vault.key() == r.vault && program.key() == r.token_program,
        LendError::WrongReserveAccount
    );
    Ok(())
}

fn check_quote_accounts(
    m: &Market,
    mint: &InterfaceAccount<Mint>,
    vault: &InterfaceAccount<TokenAccount>,
    program: &Interface<TokenInterface>,
) -> Result<()> {
    require!(
        mint.key() == m.quote_mint && vault.key() == m.liquidity_vault && program.key() == m.quote_token_program,
        LendError::WrongReserveAccount
    );
    Ok(())
}

fn accrue(m: &mut Market, o: &mut Obligation, now: i64) -> Result<()> {
    let i = accrued(o.debt, m.borrow_rate_bps, now - o.last_accrual_ts)?;
    o.debt = o.debt.checked_add(i).ok_or(LendError::Overflow)?;
    m.total_debt = m.total_debt.checked_add(i).ok_or(LendError::Overflow)?;
    o.last_accrual_ts = now;
    Ok(())
}

pub struct Limits {
    /// sum(value x LTV), USD x 1e8.
    pub borrow: u128,
    /// sum(value x liquidation threshold), USD x 1e8.
    pub liquidation: u128,
    /// Debt, USD x 1e8.
    pub debt: u128,
    pub prices: [u64; MAX_RESERVES],
}

/// Value the obligation at oracle prices. `feeds` must hold the PriceFeed of every
/// reserve the obligation has collateral in (any order; extras are ignored).
fn limits<'a>(m: &Market, o: &Obligation, feeds: &'a [AccountInfo<'a>], now: i64, check_age: bool) -> Result<Limits> {
    let mut out = Limits { borrow: 0, liquidation: 0, debt: debt_e8(o.debt, m.quote_decimals), prices: [0; MAX_RESERVES] };
    for (i, r) in m.reserves.iter().enumerate() {
        if r.is_empty() {
            continue;
        }
        let Some(ai) = feeds.iter().find(|a| a.key() == r.feed) else {
            require!(o.deposits[i] == 0, LendError::MissingFeeds);
            continue;
        };
        let f = Account::<PriceFeed>::try_from(ai)?;
        if check_age {
            require!(now - f.publish_ts <= m.max_price_age_secs, LendError::StalePrice);
        }
        out.prices[i] = f.price;
        if o.deposits[i] == 0 {
            continue;
        }
        let v = value_e8(o.deposits[i], r.decimals, f.price)?;
        out.borrow = out.borrow.checked_add(mul_div(v, r.ltv_bps as u128, BPS)?).ok_or(LendError::Overflow)?;
        out.liquidation = out
            .liquidation
            .checked_add(mul_div(v, r.liq_threshold_bps as u128, BPS)?)
            .ok_or(LendError::Overflow)?;
    }
    Ok(out)
}

// ---------------------------------------------------------------------------
// Accounts

#[derive(Accounts)]
#[instruction(id: u8)]
pub struct InitMarket<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    pub quote_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        init,
        payer = admin,
        space = 8 + Market::INIT_SPACE,
        seeds = [b"market", admin.key().as_ref(), &[id]],
        bump,
    )]
    pub market: Box<Account<'info, Market>>,
    #[account(
        init,
        payer = admin,
        seeds = [b"liquidity", market.key().as_ref()],
        bump,
        token::mint = quote_mint,
        token::authority = market,
        token::token_program = quote_token_program,
    )]
    pub liquidity_vault: Box<InterfaceAccount<'info, TokenAccount>>,
    pub quote_token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AdminMarket<'info> {
    pub admin: Signer<'info>,
    #[account(mut, has_one = admin @ LendError::NotAdmin)]
    pub market: Box<Account<'info, Market>>,
}

#[derive(Accounts)]
pub struct AddReserve<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(mut, has_one = admin @ LendError::NotAdmin)]
    pub market: Box<Account<'info, Market>>,
    #[account(mint::token_program = token_program)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        init,
        payer = admin,
        space = 8 + PriceFeed::INIT_SPACE,
        seeds = [b"feed", market.key().as_ref(), mint.key().as_ref()],
        bump,
    )]
    pub feed: Box<Account<'info, PriceFeed>>,
    #[account(
        init,
        payer = admin,
        seeds = [b"collateral", market.key().as_ref(), mint.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = market,
        token::token_program = token_program,
    )]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct PostPrice<'info> {
    pub keeper: Signer<'info>,
    #[account(has_one = keeper @ LendError::NotKeeper)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, has_one = market)]
    pub feed: Box<Account<'info, PriceFeed>>,
}

#[derive(Accounts)]
#[instruction(seed: u8)]
pub struct InitObligation<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    pub owner: Signer<'info>,
    pub market: Box<Account<'info, Market>>,
    #[account(
        init,
        payer = payer,
        space = 8 + Obligation::INIT_SPACE,
        seeds = [b"obligation", market.key().as_ref(), owner.key().as_ref(), &[seed]],
        bump,
    )]
    pub obligation: Box<Account<'info, Obligation>>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct MoveCollateral<'info> {
    pub owner: Signer<'info>,
    #[account(mut)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, has_one = market, has_one = owner)]
    pub obligation: Box<Account<'info, Obligation>>,
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut)]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, token::mint = mint, token::authority = owner, token::token_program = token_program)]
    pub user_token: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
pub struct MoveDebt<'info> {
    pub owner: Signer<'info>,
    #[account(mut)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, has_one = market, has_one = owner)]
    pub obligation: Box<Account<'info, Obligation>>,
    pub quote_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut)]
    pub liquidity_vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, token::mint = quote_mint, token::authority = owner, token::token_program = token_program)]
    pub user_token: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
pub struct Repay<'info> {
    pub payer: Signer<'info>,
    #[account(mut)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, has_one = market)]
    pub obligation: Box<Account<'info, Obligation>>,
    pub quote_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut)]
    pub liquidity_vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, token::mint = quote_mint, token::authority = payer, token::token_program = token_program)]
    pub payer_token: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
pub struct RepayWithCollateral<'info> {
    pub owner: Signer<'info>,
    #[account(mut)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, has_one = market, has_one = owner)]
    pub obligation: Box<Account<'info, Obligation>>,
}

#[derive(Accounts)]
pub struct Liquidate<'info> {
    pub liquidator: Signer<'info>,
    #[account(mut)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, has_one = market)]
    pub obligation: Box<Account<'info, Obligation>>,
    pub collateral_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut)]
    pub collateral_vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, token::mint = collateral_mint, token::token_program = collateral_token_program)]
    pub liquidator_collateral: Box<InterfaceAccount<'info, TokenAccount>>,
    pub quote_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut)]
    pub liquidity_vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, token::mint = quote_mint, token::authority = liquidator, token::token_program = quote_token_program)]
    pub liquidator_quote: Box<InterfaceAccount<'info, TokenAccount>>,
    pub collateral_token_program: Interface<'info, TokenInterface>,
    pub quote_token_program: Interface<'info, TokenInterface>,
}

// ---------------------------------------------------------------------------
// Events

#[event]
pub struct PriceChanged {
    pub feed: Pubkey,
    pub old: u64,
    pub new: u64,
    pub ts: i64,
}

#[event]
pub struct Deposited {
    pub obligation: Pubkey,
    pub slot: u8,
    pub amount: u64,
}

#[event]
pub struct Withdrawn {
    pub obligation: Pubkey,
    pub slot: u8,
    pub amount: u64,
}

#[event]
pub struct Borrowed {
    pub obligation: Pubkey,
    pub amount: u64,
}

#[event]
pub struct Repaid {
    pub obligation: Pubkey,
    pub amount: u64,
}

#[event]
pub struct RepaidWithCollateral {
    pub obligation: Pubkey,
    pub slot: u8,
    pub collateral: u64,
    pub repaid: u64,
}

#[event]
pub struct Liquidated {
    pub obligation: Pubkey,
    pub liquidator: Pubkey,
    pub slot: u8,
    pub repaid: u64,
    pub seized: u64,
    pub price: u64,
}
