use anchor_lang::prelude::*;

use crate::error::LendError;

pub const MAX_RESERVES: usize = 8;
pub const BPS: u128 = 10_000;
/// Oracle prices are USD per protocol unit (raw / 10^decimals) with 8 decimals.
pub const PRICE_SCALE: u128 = 100_000_000;
pub const YEAR_SECS: u128 = 365 * 86_400;

/// Which real market a replica market mirrors. Only changes labels and the
/// liquidation shape (Kamino: partial close factor; Jupiter Lend: whole position).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum Protocol {
    Kamino,
    Jupiter,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, InitSpace, Debug, PartialEq, Eq)]
pub struct Reserve {
    /// Collateral mint (a Token-2022 replica of an xStock). Default = empty slot.
    pub mint: Pubkey,
    /// PriceFeed account for this mint.
    pub feed: Pubkey,
    /// Collateral vault, a token account owned by the market PDA.
    pub vault: Pubkey,
    pub token_program: Pubkey,
    /// Ticker, ASCII, zero padded ("TSLAx\0\0\0").
    pub symbol: [u8; 8],
    pub decimals: u8,
    /// Max borrow LTV.
    pub ltv_bps: u16,
    /// Liquidation threshold: liquidatable when debt > sum(value x threshold).
    pub liq_threshold_bps: u16,
    /// Bonus paid to the liquidator on the collateral it seizes.
    pub liq_bonus_bps: u16,
    /// Collateral deposited by every obligation, raw units.
    pub deposited: u64,
}

impl Reserve {
    pub fn is_empty(&self) -> bool {
        self.mint == Pubkey::default()
    }
}

#[account]
#[derive(InitSpace, Debug)]
pub struct Market {
    pub admin: Pubkey,
    /// Posts oracle prices (the devnet keeper that mirrors the mainnet oracle).
    pub keeper: Pubkey,
    pub id: u8,
    pub protocol: Protocol,
    /// Debt mint (replica USDC, valued at $1).
    pub quote_mint: Pubkey,
    pub quote_decimals: u8,
    /// Liquidity vault holding the debt token, owned by the market PDA.
    pub liquidity_vault: Pubkey,
    pub quote_token_program: Pubkey,
    /// Share of the debt one liquidation may repay (Kamino 20%, Jupiter Lend 100%).
    pub close_factor_bps: u16,
    /// Simple borrow APR, accrued on every touch of an obligation.
    pub borrow_rate_bps: u16,
    /// Concession on repay-with-collateral, the replica of the swap leg of a flash repay.
    pub swap_fee_bps: u16,
    /// Oracle older than this refuses borrows, withdrawals and liquidations.
    pub max_price_age_secs: i64,
    pub total_debt: u64,
    pub reserves: [Reserve; MAX_RESERVES],
    pub bump: u8,
}

impl Market {
    pub fn slot(&self, i: u8) -> Result<&Reserve> {
        let r = self.reserves.get(i as usize).ok_or(error!(LendError::BadReserve))?;
        require!(!r.is_empty(), LendError::BadReserve);
        Ok(r)
    }
}

#[account]
#[derive(InitSpace, Debug)]
pub struct PriceFeed {
    pub market: Pubkey,
    pub mint: Pubkey,
    /// USD per protocol unit, 8 decimals. The per-share price is this over the mint's Scaled UI multiplier.
    pub price: u64,
    /// When the keeper last posted (crank time).
    pub publish_ts: i64,
    /// When the price last changed: the evidence of a freeze.
    pub last_change_ts: i64,
    /// Market status the source oracle reported: true while it is publishing.
    pub market_open: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace, Debug)]
pub struct Obligation {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub seed: u8,
    /// Raw collateral per market reserve slot.
    pub deposits: [u64; MAX_RESERVES],
    /// Debt in quote base units, interest included up to last_accrual_ts.
    pub debt: u64,
    pub last_accrual_ts: i64,
    pub bump: u8,
}

/// Collateral value in USD x 1e8.
pub fn value_e8(raw: u64, decimals: u8, price: u64) -> Result<u128> {
    (raw as u128)
        .checked_mul(price as u128)
        .and_then(|v| v.checked_div(10u128.pow(decimals as u32)))
        .ok_or(error!(LendError::Overflow))
}

/// Debt in USD x 1e8 (the quote token is valued at $1).
pub fn debt_e8(debt: u64, quote_decimals: u8) -> u128 {
    (debt as u128) * PRICE_SCALE / 10u128.pow(quote_decimals as u32)
}

pub fn mul_div(a: u128, b: u128, c: u128) -> Result<u128> {
    a.checked_mul(b).and_then(|v| v.checked_div(c)).ok_or(error!(LendError::Overflow))
}

/// Simple interest from last_accrual_ts to now, rounded up.
pub fn accrued(debt: u64, rate_bps: u16, dt: i64) -> Result<u64> {
    if debt == 0 || rate_bps == 0 || dt <= 0 {
        return Ok(0);
    }
    let num = (debt as u128)
        .checked_mul(rate_bps as u128)
        .and_then(|v| v.checked_mul(dt as u128))
        .ok_or(error!(LendError::Overflow))?;
    let den = BPS * YEAR_SECS;
    u64::try_from(num.div_ceil(den)).map_err(|_| error!(LendError::Overflow))
}
