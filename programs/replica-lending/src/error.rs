use anchor_lang::prelude::*;

#[error_code]
pub enum LendError {
    #[msg("Signer is not the market admin")]
    NotAdmin,
    #[msg("Signer is not the market keeper")]
    NotKeeper,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Arithmetic overflow")]
    Overflow,
    #[msg("Reserve slot is empty or out of range")]
    BadReserve,
    #[msg("Reserve slot is already in use")]
    ReserveTaken,
    #[msg("Liquidation threshold must be at least the LTV and below 100%")]
    BadRiskParams,
    #[msg("Account does not belong to this reserve")]
    WrongReserveAccount,
    #[msg("Price must be greater than zero")]
    ZeroPrice,
    #[msg("Oracle price is older than the market allows; the keeper must post first")]
    StalePrice,
    #[msg("Not enough collateral deposited")]
    InsufficientCollateral,
    #[msg("Borrow or withdrawal would exceed the borrow limit (max LTV)")]
    BorrowLimit,
    #[msg("Not enough liquidity in the market")]
    InsufficientLiquidity,
    #[msg("Obligation is healthy: health is not below 1")]
    Healthy,
    #[msg("Repay exceeds the close factor")]
    CloseFactor,
    #[msg("No debt to repay")]
    NoDebt,
    #[msg("Repay with collateral would lower health")]
    HealthWouldFall,
    #[msg("Repay is below the minimum the caller accepted")]
    Slippage,
    #[msg("Every price feed of the obligation's collateral must be passed, in reserve order")]
    MissingFeeds,
}
