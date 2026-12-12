use anchor_lang::prelude::*;

#[error_code]
pub enum CoverError {
    #[msg("Signer is not the pool admin")]
    NotAdmin,
    #[msg("Signer is not the pool settler")]
    NotSettler,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Arithmetic overflow")]
    Overflow,
    #[msg("Pool has shares but no capital; deposits are closed")]
    PoolInsolvent,
    #[msg("Not enough shares in this position")]
    InsufficientShares,
    #[msg("Position is still locked up")]
    LockedUp,
    #[msg("Withdrawals are blocked while a series is frozen")]
    SeriesFrozen,
    #[msg("Withdrawal would take capital that backs open policies")]
    CapitalLocked,
    #[msg("Stock is not listed in the pool's exposure caps")]
    StockNotListed,
    #[msg("Pool exposure cap table is full")]
    CapTableFull,
    #[msg("Settlement time must be after freeze time")]
    BadSchedule,
    #[msg("Series is not in the required state")]
    WrongSeriesState,
    #[msg("Too early for this step")]
    TooEarly,
    #[msg("Series no longer sells cover")]
    SalesClosed,
    #[msg("Price must be greater than zero")]
    ZeroPrice,
    #[msg("Strike and width must be in (0, 10000] bps and strike + width <= 10000")]
    BadTerms,
    #[msg("Quote has expired")]
    QuoteExpired,
    #[msg("Missing ed25519 signature instruction before buy_cover")]
    MissingSignature,
    #[msg("ed25519 instruction is malformed")]
    MalformedSignature,
    #[msg("Quote was not signed by the pool's quote signer")]
    WrongQuoteSigner,
    #[msg("Signed quote does not match the purchase")]
    QuoteMismatch,
    #[msg("Pool capital cannot back this policy")]
    OverCapacity,
    #[msg("Stock exposure cap reached")]
    OverStockCap,
    #[msg("Policy already claimed")]
    AlreadyClaimed,
    #[msg("Policy pays nothing")]
    NothingToClaim,
    #[msg("Claim window still open for an unpaid in-the-money policy")]
    ClaimWindowOpen,
    #[msg("Too late: the market has reopened")]
    TooLate,
    #[msg("Signer is not the program's upgrade authority")]
    NotUpgradeAuthority,
    #[msg("Pool has no underwriters")]
    EmptyPool,
    #[msg("Payout must go to a token account owned by the policy's buyer")]
    WrongDestination,
    #[msg("A series can be voided only two days after its settlement time")]
    VoidTooEarly,
    #[msg("Deposits are closed while a series is frozen or has unresolved policies")]
    DepositsClosed,
}
