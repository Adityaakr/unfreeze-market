use anchor_lang::prelude::*;

use crate::error::CoverError;

/// Ticker, ASCII, zero padded ("NVDA\0\0\0\0").
pub type Stock = [u8; 8];

pub const MAX_STOCKS: usize = 8;
pub const BPS: u64 = 10_000;
/// How long after its settlement time a stuck series can be voided.
pub const VOID_GRACE_SECS: i64 = 2 * 86_400;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, InitSpace, Debug, PartialEq, Eq)]
pub struct StockCap {
    pub stock: [u8; 8],
    /// Most the pool may owe on this stock at once (sum of max payouts), USDC base units.
    pub cap: u64,
    /// Sum of max payouts of open policies on this stock.
    pub exposure: u64,
}

#[account]
#[derive(InitSpace, Debug)]
pub struct Pool {
    pub admin: Pubkey,
    /// Posts reference close and settlement prices (stated trust on devnet).
    pub settler: Pubkey,
    /// ed25519 key whose signature every quote must carry.
    pub quote_signer: Pubkey,
    pub usdc_mint: Pubkey,
    pub vault: Pubkey,
    /// Underwriter capital owned by shareholders: deposits + premiums - payouts - withdrawals.
    pub capital: u64,
    pub total_shares: u64,
    /// Sum of max payouts of every policy not yet claimed or expired.
    pub locked: u64,
    /// Series frozen, or settled/void with policies not yet claimed or expired.
    /// Deposits and withdrawals need zero, so nobody enters or leaves at a share
    /// price that ignores a known outcome.
    pub active_series: u32,
    pub lockup_secs: i64,
    /// Seconds after settlement an in-the-money policy may still be claimed before expire.
    pub claim_window_secs: i64,
    pub caps: [StockCap; MAX_STOCKS],
    pub bump: u8,
    pub vault_bump: u8,
}

impl Pool {
    pub fn cap_index(&self, stock: &Stock) -> Option<usize> {
        if *stock == [0u8; 8] {
            return None;
        }
        self.caps.iter().position(|c| c.stock == *stock)
    }

    /// Capital not backing open policies.
    pub fn free_capital(&self) -> u64 {
        self.capital.saturating_sub(self.locked)
    }

    pub fn shares_for_deposit(&self, amount: u64) -> Result<u64> {
        if self.total_shares == 0 {
            return Ok(amount);
        }
        require!(self.capital > 0, CoverError::PoolInsolvent);
        mul_div(amount, self.total_shares, self.capital)
    }

    pub fn amount_for_shares(&self, shares: u64) -> Result<u64> {
        if self.total_shares == 0 {
            return Ok(0);
        }
        mul_div(shares, self.capital, self.total_shares)
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum SeriesStatus {
    /// Selling cover; the freeze has not been recorded.
    Open,
    /// Reference close recorded; still selling until the settlement time.
    Frozen,
    /// Settlement price recorded; policies claim or expire.
    Settled,
    /// Cancelled by the admin after the settler failed to act; policies are refunded their premium.
    Void,
}

#[account]
#[derive(InitSpace, Debug)]
pub struct Series {
    pub pool: Pubkey,
    pub stock: [u8; 8],
    /// Friday 20:00 ET, unix seconds.
    pub freeze_ts: i64,
    /// Monday 09:30 ET (or the calendar's next open), unix seconds.
    pub settle_ts: i64,
    /// Oracle price at the freeze, USD with 6 decimals per share.
    pub reference_close: u64,
    /// First oracle price at or after the open, USD with 6 decimals per share.
    pub settlement_price: u64,
    pub status: SeriesStatus,
    pub settled_at: i64,
    pub policies: u32,
    pub total_notional: u64,
    pub total_premium: u64,
    /// Sum of max payouts of this series' open policies.
    pub locked: u64,
    pub paid: u64,
    pub bump: u8,
}

impl Series {
    /// Drop from reference close to settlement in parts per billion, 0 if it rose.
    pub fn drop_ppb(&self) -> u64 {
        if self.reference_close == 0 || self.settlement_price >= self.reference_close {
            return 0;
        }
        let d = (self.reference_close - self.settlement_price) as u128 * 1_000_000_000u128
            / self.reference_close as u128;
        d as u64
    }
}

#[account]
#[derive(InitSpace, Debug)]
pub struct Policy {
    pub pool: Pubkey,
    pub series: Pubkey,
    pub buyer: Pubkey,
    pub nonce: u64,
    /// Collateral value covered, USDC base units.
    pub notional: u64,
    /// Drop the buyer absorbs before cover pays, bps of the reference close.
    pub strike_bps: u16,
    /// Range of drop covered beyond the strike, bps.
    pub width_bps: u16,
    pub premium: u64,
    /// notional * width: the most this policy can pay, reserved at purchase.
    pub max_payout: u64,
    pub claimed: bool,
    pub payout: u64,
    pub bought_at: i64,
    pub bump: u8,
}

impl Policy {
    /// N * min(max(drop - K, 0), W) with drop measured against the reference close;
    /// the premium back if the series was voided.
    pub fn payout_for(&self, series: &Series) -> u64 {
        match series.status {
            SeriesStatus::Settled => payout(self.notional, self.strike_bps, self.width_bps, series.drop_ppb()),
            SeriesStatus::Void => self.premium,
            _ => 0,
        }
    }
}

pub fn payout(notional: u64, strike_bps: u16, width_bps: u16, drop_ppb: u64) -> u64 {
    let k = strike_bps as u64 * 100_000; // bps -> ppb
    let w = width_bps as u64 * 100_000;
    let covered = drop_ppb.saturating_sub(k).min(w);
    (notional as u128 * covered as u128 / 1_000_000_000u128) as u64
}

pub fn max_payout(notional: u64, width_bps: u16) -> Result<u64> {
    mul_div(notional, width_bps as u64, BPS)
}

#[account]
#[derive(InitSpace, Debug)]
pub struct UnderwriterPosition {
    pub pool: Pubkey,
    pub owner: Pubkey,
    pub shares: u64,
    pub lockup_end: i64,
    pub bump: u8,
}

pub fn mul_div(a: u64, b: u64, c: u64) -> Result<u64> {
    require!(c > 0, CoverError::Overflow);
    let r = a as u128 * b as u128 / c as u128;
    u64::try_from(r).map_err(|_| error!(CoverError::Overflow))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn payout_shape() {
        // 10% strike, 10% width, 1000 USDC notional.
        let n = 1_000_000_000;
        assert_eq!(payout(n, 1000, 1000, 0), 0);
        assert_eq!(payout(n, 1000, 1000, 100_000_000), 0); // exactly at strike
        assert_eq!(payout(n, 1000, 1000, 150_000_000), 50_000_000); // 5% past strike
        assert_eq!(payout(n, 1000, 1000, 200_000_000), 100_000_000); // full width
        assert_eq!(payout(n, 1000, 1000, 900_000_000), 100_000_000); // capped
        assert_eq!(max_payout(n, 1000).unwrap(), 100_000_000);
    }

    #[test]
    fn drop_measure() {
        let mut s = Series {
            pool: Pubkey::default(),
            stock: *b"NVDA\0\0\0\0",
            freeze_ts: 0,
            settle_ts: 0,
            reference_close: 180_000_000,
            settlement_price: 162_000_000,
            status: SeriesStatus::Settled,
            settled_at: 0,
            policies: 0,
            total_notional: 0,
            total_premium: 0,
            locked: 0,
            paid: 0,
            bump: 0,
        };
        assert_eq!(s.drop_ppb(), 100_000_000);
        s.settlement_price = 200_000_000;
        assert_eq!(s.drop_ppb(), 0);
    }
}
