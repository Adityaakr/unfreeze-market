mod common;

use anchor_lang::prelude::Pubkey;
use common::*;
use ed25519_dalek::SigningKey;
use gap_cover::quote::{quote_message, QUOTE_LEN};
use gap_cover::state::SeriesStatus;
use gap_cover::BuyCoverArgs;
use solana_signer::Signer as _;

const T0: i64 = 1_765_000_000;
const FREEZE: i64 = T0 + 5_000; // after the 1h underwriter lock-up
const SETTLE: i64 = T0 + 200_000;
const REF: u64 = 180_000_000; // $180.00

fn args(nonce: u64) -> BuyCoverArgs {
    BuyCoverArgs {
        notional: 10_000 * USDC,
        strike_bps: 1_000, // absorbs a 10% drop
        width_bps: 1_000,  // covers the next 10%
        premium: 40 * USDC,
        expiry: T0 + 600,
        nonce,
    }
}

fn funded(env: &mut Env, capital: u64) -> (solana_keypair::Keypair, Pubkey) {
    let (uw, uw_ta) = env.user(capital);
    env.deposit(&uw, uw_ta, capital).unwrap();
    (uw, uw_ta)
}

fn expect_err(r: Result<impl std::fmt::Debug, String>, needle: &str) {
    match r {
        Ok(v) => panic!("expected failure containing {needle:?}, got Ok({v:?})"),
        Err(e) => assert!(e.contains(needle), "expected {needle:?} in:\n{e}"),
    }
}

#[test]
fn full_weekend_lifecycle() {
    let mut env = Env::new();
    let (uw, uw_ta) = funded(&mut env, 20_000 * USDC);
    let p = env.pool_state();
    assert_eq!(p.capital, 20_000 * USDC);
    assert_eq!(p.total_shares, 20_000 * USDC);
    assert_eq!(env.balance(&env.vault), 20_000 * USDC);

    let series = env.open_series(NVDA, FREEZE, SETTLE).unwrap();
    assert_eq!(env.series_state(&series).status, SeriesStatus::Open);

    let (buyer, buyer_ta) = env.user(1_000 * USDC);
    let policy = env.buy(&buyer, buyer_ta, series, args(1)).unwrap();
    assert_eq!(env.balance(&buyer_ta), 960 * USDC);
    let pol = env.policy_state(&policy);
    assert_eq!(pol.max_payout, 1_000 * USDC);
    assert_eq!(pol.buyer, buyer.pubkey());
    let p = env.pool_state();
    assert_eq!(p.capital, 20_040 * USDC);
    assert_eq!(p.locked, 1_000 * USDC);
    assert_eq!(p.caps[0].exposure, 1_000 * USDC);

    env.warp_to(FREEZE);
    env.mark_freeze(series, REF).unwrap();
    assert_eq!(env.pool_state().active_series, 1);
    expect_err(env.withdraw(&uw, uw_ta, USDC), "SeriesFrozen");
    // Nobody can buy into the pool while the outcome is forming either.
    let (late, late_ta) = env.user(1_000 * USDC);
    expect_err(env.deposit(&late, late_ta, 1_000 * USDC), "DepositsClosed");

    // Buying during the weekend still works (the quote prices it).
    let (b2, b2_ta) = env.user(100 * USDC);
    let mut a2 = args(7);
    a2.notional = 1_000 * USDC;
    a2.premium = 5 * USDC;
    a2.expiry = FREEZE + 600;
    let p2 = env.buy(&b2, b2_ta, series, a2).unwrap();

    expect_err(env.settle(series, 153_000_000), "TooEarly");
    env.warp_to(SETTLE + 60);
    // Opens 15% lower: 5% past the strike -> 500 USDC on 10k notional.
    env.settle(series, 153_000_000).unwrap();
    let s = env.series_state(&series);
    assert_eq!(s.status, SeriesStatus::Settled);
    assert_eq!(s.drop_ppb(), 150_000_000);
    // Settled, but policies are unpaid: the pool stays locked so nobody exits at a stale share price.
    assert_eq!(env.pool_state().active_series, 1);
    expect_err(env.withdraw(&uw, uw_ta, USDC), "SeriesFrozen");
    expect_err(env.buy(&b2, b2_ta, series, BuyCoverArgs { expiry: SETTLE + 600, nonce: 8, ..a2 }), "SalesClosed");

    env.claim(&buyer, series, policy, buyer_ta).unwrap();
    assert_eq!(env.balance(&buyer_ta), 1_460 * USDC);
    let pol = env.policy_state(&policy);
    assert!(pol.claimed);
    assert_eq!(pol.payout, 500 * USDC);
    expect_err(env.claim(&buyer, series, policy, buyer_ta), "AlreadyClaimed");

    let p = env.pool_state();
    assert_eq!(p.capital, 20_045 * USDC - 500 * USDC);
    assert_eq!(p.locked, 100 * USDC); // b2's policy still open

    // b2 is in the money too; a keeper claims its 50 for it, into b2's account.
    let (keeper, keeper_ta) = env.user(0);
    expect_err(env.claim(&keeper, series, p2, keeper_ta), "WrongDestination");
    env.claim(&keeper, series, p2, b2_ta).unwrap();
    assert_eq!(env.balance(&b2_ta), 145 * USDC);
    assert_eq!(env.pool_state().active_series, 0);

    // Claimed policies close and refund rent to the buyer; anyone may crank it.
    let (cranker, _) = env.user(0);
    env.expire(&cranker, series, policy, buyer.pubkey()).unwrap();
    assert!(!env.exists(&policy));
    expect_err(env.claim(&buyer, series, policy, buyer_ta), "AccountNotInitialized");

    let p = env.pool_state();
    assert_eq!(p.locked, 0);
    assert_eq!(p.caps[0].exposure, 0);
    assert_eq!(env.balance(&env.vault), p.capital);

    // Underwriter exits with deposits + premiums - payouts.
    let shares = env.position_state(&uw.pubkey()).shares;
    env.withdraw(&uw, uw_ta, shares).unwrap();
    assert_eq!(env.balance(&uw_ta), 20_045 * USDC - 550 * USDC);
    assert_eq!(env.pool_state().capital, 0);
    assert_eq!(env.pool_state().total_shares, 0);
}

#[test]
fn shares_track_pool_value() {
    let mut env = Env::new();
    let (a, a_ta) = funded(&mut env, 1_000 * USDC);
    let series = env.open_series(NVDA, FREEZE, SETTLE).unwrap();
    let (buyer, buyer_ta) = env.user(1_000 * USDC);
    let mut q = args(1);
    q.notional = 1_000 * USDC;
    q.premium = 100 * USDC;
    env.buy(&buyer, buyer_ta, series, q).unwrap();
    // Pool now worth 1100 for 1000 shares: 550 buys 500 shares.
    let (b, b_ta) = env.user(550 * USDC);
    env.deposit(&b, b_ta, 550 * USDC).unwrap();
    assert_eq!(env.position_state(&b.pubkey()).shares, 500 * USDC);
    assert_eq!(env.position_state(&a.pubkey()).shares, 1_000 * USDC);
    let _ = a_ta;
}

#[test]
fn withdraw_refusals() {
    let mut env = Env::new();
    let (uw, uw_ta) = funded(&mut env, 2_000 * USDC);
    expect_err(env.withdraw(&uw, uw_ta, USDC), "LockedUp");
    env.warp_to(T0 + LOCKUP);
    expect_err(env.withdraw(&uw, uw_ta, 3_000 * USDC), "InsufficientShares");
    expect_err(env.withdraw(&uw, uw_ta, 0), "ZeroAmount");

    let series = env.open_series(NVDA, FREEZE, SETTLE).unwrap();
    let (buyer, buyer_ta) = env.user(100 * USDC);
    let mut q = args(1);
    q.notional = 15_000 * USDC; // reserves 1500
    q.premium = 0;
    q.expiry = T0 + LOCKUP + 600;
    env.buy(&buyer, buyer_ta, series, q).unwrap();
    // 2000 capital, 1500 locked: only 500 is free.
    expect_err(env.withdraw(&uw, uw_ta, 600 * USDC), "CapitalLocked");
    env.withdraw(&uw, uw_ta, 500 * USDC).unwrap();
    assert_eq!(env.balance(&uw_ta), 500 * USDC);

    env.warp_to(FREEZE);
    env.mark_freeze(series, REF).unwrap();
    expect_err(env.withdraw(&uw, uw_ta, USDC), "SeriesFrozen");

    // Someone else's position cannot be drained into an attacker account.
    let (thief, thief_ta) = env.user(0);
    let i = Env::ix(
        gap_cover::accounts::Withdraw {
            owner: thief.pubkey(),
            pool: env.pool,
            usdc_mint: env.mint,
            vault: env.vault,
            destination: thief_ta,
            position: env.position(&uw.pubkey()),
            token_program: anchor_spl::token::spl_token::ID,
        },
        gap_cover::instruction::Withdraw { shares: USDC },
    );
    expect_err(env.send(&[i], &[&thief]), "ConstraintSeeds");
}

#[test]
fn buy_cover_signature_refusals() {
    let mut env = Env::new();
    funded(&mut env, 20_000 * USDC);
    let series = env.open_series(NVDA, FREEZE, SETTLE).unwrap();
    let (buyer, ta) = env.user(1_000 * USDC);
    let a = args(1);
    let msg = env.quote(&series, &buyer.pubkey(), &a);
    assert_eq!(msg.len(), QUOTE_LEN);

    // No signature instruction at all.
    let buy = env.buy_cover_ix(&buyer.pubkey(), ta, series, a);
    expect_err(env.send(std::slice::from_ref(&buy), &[&buyer]), "MissingSignature");

    // Signed by a key that is not the pool's quote signer.
    let rogue = SigningKey::from_bytes(&[7u8; 32]);
    expect_err(env.send(&[ed25519_ix(&rogue, &msg), buy.clone()], &[&buyer]), "WrongQuoteSigner");

    // A genuine signature over cheaper terms cannot buy these terms.
    let cheap = BuyCoverArgs { premium: USDC, ..a };
    let cheap_msg = env.quote(&series, &buyer.pubkey(), &cheap);
    expect_err(env.send(&[ed25519_ix(&env.quote_key, &cheap_msg), buy.clone()], &[&buyer]), "QuoteMismatch");

    // A quote issued to another wallet cannot be used by this one.
    let other = Pubkey::new_unique();
    let other_msg = env.quote(&series, &other, &a);
    expect_err(env.send(&[ed25519_ix(&env.quote_key, &other_msg), buy.clone()], &[&buyer]), "QuoteMismatch");

    // Forged signature bytes with the right key: the precompile rejects the transaction.
    let mut bad = ed25519_ix(&env.quote_key, &msg);
    bad.data[48] ^= 0xff;
    expect_err(env.send(&[bad, buy.clone()], &[&buyer]), "InstructionError(0, Custom(2))");

    // Signature instruction that points at data outside itself.
    let mut ext = ed25519_ix(&env.quote_key, &msg);
    ext.data[4..6].copy_from_slice(&0u16.to_le_bytes());
    let r = env.send(&[ext, buy.clone()], &[&buyer]);
    assert!(r.is_err());

    // Nothing moved.
    assert_eq!(env.balance(&ta), 1_000 * USDC);
    assert_eq!(env.pool_state().locked, 0);

    // The real one works once, and the same quote cannot be replayed.
    env.buy(&buyer, ta, series, a).unwrap();
    expect_err(env.buy(&buyer, ta, series, a), "already in use");
}

#[test]
fn buy_cover_terms_and_capacity_refusals() {
    let mut env = Env::new();
    funded(&mut env, 2_000 * USDC);
    let series = env.open_series(NVDA, FREEZE, SETTLE).unwrap();
    let (buyer, ta) = env.user(1_000 * USDC);

    let mut expired = args(1);
    expired.expiry = T0 - 1;
    expect_err(env.buy(&buyer, ta, series, expired), "QuoteExpired");

    expect_err(env.buy(&buyer, ta, series, BuyCoverArgs { width_bps: 0, ..args(2) }), "BadTerms");
    expect_err(env.buy(&buyer, ta, series, BuyCoverArgs { strike_bps: 9_500, width_bps: 1_000, ..args(2) }), "BadTerms");
    expect_err(env.buy(&buyer, ta, series, BuyCoverArgs { notional: 0, ..args(2) }), "ZeroAmount");

    // Max payout 2100 > capital 2000 + premium 40.
    let big = BuyCoverArgs { notional: 21_000 * USDC, ..args(3) };
    expect_err(env.buy(&buyer, ta, series, big), "OverCapacity");
    // 2040 <= 2000 + 40 fits exactly: full collateralisation counts the premium just paid.
    let exact = BuyCoverArgs { notional: 20_400 * USDC, ..args(4) };
    env.buy(&buyer, ta, series, exact).unwrap();
    let p = env.pool_state();
    assert_eq!(p.locked, p.capital);
    assert_eq!(env.balance(&env.vault), p.capital);
    // Anything more is refused.
    expect_err(env.buy(&buyer, ta, series, BuyCoverArgs { notional: 10 * USDC, premium: 0, ..args(5) }), "OverCapacity");

    // Per-stock cap: TSLA is capped at 1000 USDC of max payout.
    let mut env = Env::new();
    funded(&mut env, 50_000 * USDC);
    let tsla = env.open_series(TSLA, FREEZE, SETTLE).unwrap();
    let (buyer, ta) = env.user(1_000 * USDC);
    env.buy(&buyer, ta, tsla, BuyCoverArgs { notional: 6_000 * USDC, ..args(1) }).unwrap();
    expect_err(env.buy(&buyer, ta, tsla, BuyCoverArgs { notional: 5_000 * USDC, ..args(2) }), "OverStockCap");
    env.buy(&buyer, ta, tsla, BuyCoverArgs { notional: 4_000 * USDC, ..args(3) }).unwrap();
    assert_eq!(env.pool_state().caps[1].exposure, 1_000 * USDC);

    // Too poor to pay the premium: the token program refuses, nothing is created.
    let nvda = env.open_series(NVDA, FREEZE, SETTLE).unwrap();
    let (poor, poor_ta) = env.user(USDC);
    let r = env.buy(&poor, poor_ta, nvda, args(1));
    assert!(r.is_err());
}

#[test]
fn admin_and_settler_refusals() {
    let mut env = Env::new();
    let (mallory, _) = env.user(0);
    expect_err(env.set_cap_as(&mallory, NVDA, u64::MAX), "NotAdmin");
    expect_err(env.open_series_as(&mallory, NVDA, FREEZE, SETTLE), "NotAdmin");
    expect_err(env.open_series(*b"AAPL\0\0\0\0", FREEZE, SETTLE), "StockNotListed");
    expect_err(env.open_series(NVDA, SETTLE, FREEZE), "BadSchedule");
    for (i, t) in [b"A", b"B", b"C", b"D", b"E", b"F"].iter().enumerate() {
        let mut s = [0u8; 8];
        s[0] = t[0];
        env.set_cap(s, 1).unwrap();
        assert_eq!(env.pool_state().caps[i + 2].stock, s);
    }
    expect_err(env.set_cap(*b"ZZZ\0\0\0\0\0", 1), "CapTableFull");
    env.set_cap(NVDA, 7).unwrap(); // updating an existing entry still works
    assert_eq!(env.pool_state().caps[0].cap, 7);

    let mut env = Env::new();
    let series = env.open_series(NVDA, FREEZE, SETTLE).unwrap();
    expect_err(env.open_series(NVDA, FREEZE, SETTLE), "already in use");
    let (mallory, _) = env.user(0);
    expect_err(env.mark_freeze(series, REF), "TooEarly");
    env.warp_to(FREEZE);
    expect_err(env.mark_freeze_as(&mallory, series, REF), "NotSettler");
    expect_err(env.mark_freeze(series, 0), "ZeroPrice");
    expect_err(env.settle(series, REF), "WrongSeriesState");
    env.mark_freeze(series, REF).unwrap();
    expect_err(env.mark_freeze(series, REF), "WrongSeriesState");
    env.warp_to(SETTLE);
    expect_err(env.settle_as(&mallory, series, REF), "NotSettler");
    env.settle(series, REF).unwrap();
    expect_err(env.settle(series, REF), "WrongSeriesState");
}

#[test]
fn claim_and_expire_paths() {
    let mut env = Env::new();
    funded(&mut env, 20_000 * USDC);
    let series = env.open_series(NVDA, FREEZE, SETTLE).unwrap();
    let (itm, itm_ta) = env.user(1_000 * USDC);
    let (otm, otm_ta) = env.user(1_000 * USDC);
    let p_itm = env.buy(&itm, itm_ta, series, args(1)).unwrap();
    // A deeper strike: absorbs 20% before paying.
    let p_otm = env.buy(&otm, otm_ta, series, BuyCoverArgs { strike_bps: 2_000, ..args(1) }).unwrap();
    let (cranker, _) = env.user(0);

    expect_err(env.claim(&itm, series, p_itm, itm_ta), "WrongSeriesState");
    expect_err(env.expire(&cranker, series, p_itm, itm.pubkey()), "WrongSeriesState");

    env.warp_to(FREEZE);
    env.mark_freeze(series, REF).unwrap();
    env.warp_to(SETTLE);
    env.settle(series, 144_000_000).unwrap(); // -20%: itm pays full width, otm pays 0

    expect_err(env.claim(&otm, series, p_otm, otm_ta), "NothingToClaim");
    // Anyone can push a claim, but only into the buyer's own token account.
    let cranker_ta = env.token_account(&cranker.pubkey(), 0);
    expect_err(env.claim(&cranker, series, p_itm, cranker_ta), "WrongDestination");
    // Rent goes back to the buyer, not the cranker.
    expect_err(env.expire(&cranker, series, p_otm, cranker.pubkey()), "ConstraintHasOne");

    // An out-of-the-money policy expires at once and frees its reserve.
    let locked = env.pool_state().locked;
    env.expire(&cranker, series, p_otm, otm.pubkey()).unwrap();
    assert!(!env.exists(&p_otm));
    assert_eq!(env.pool_state().locked, locked - 1_000 * USDC);

    // An unclaimed winner cannot be expired inside the claim window...
    expect_err(env.expire(&cranker, series, p_itm, itm.pubkey()), "ClaimWindowOpen");
    // ...and can be after it; the reserve returns to underwriters.
    env.warp_to(SETTLE + CLAIM_WINDOW + 1);
    let capital = env.pool_state().capital;
    env.expire(&cranker, series, p_itm, itm.pubkey()).unwrap();
    let p = env.pool_state();
    assert_eq!(p.locked, 0);
    assert_eq!(p.capital, capital);
    assert_eq!(p.active_series, 0);
    assert_eq!(env.series_state(&series).locked, 0);
}

#[test]
fn void_refunds_premiums_when_the_settler_never_acts() {
    let mut env = Env::new();
    let (uw, uw_ta) = funded(&mut env, 20_000 * USDC);
    let series = env.open_series(NVDA, FREEZE, SETTLE).unwrap();
    let (buyer, ta) = env.user(1_000 * USDC);
    let policy = env.buy(&buyer, ta, series, args(1)).unwrap();
    env.warp_to(FREEZE);
    env.mark_freeze(series, REF).unwrap();
    // The settler disappears. Withdrawals stay blocked until the admin voids the series.
    let admin = env.admin.insecure_clone();
    env.warp_to(SETTLE + 86_400);
    expect_err(env.void_series(&admin, series), "VoidTooEarly");
    env.warp_to(SETTLE + 2 * 86_400);
    let (mallory, _) = env.user(0);
    expect_err(env.void_series(&mallory, series), "NotAdmin");
    env.void_series(&admin, series).unwrap();
    assert_eq!(env.series_state(&series).status, SeriesStatus::Void);
    expect_err(env.withdraw(&uw, uw_ta, USDC), "SeriesFrozen");
    // The policy gets its premium back; the pool unlocks.
    let (keeper, _) = env.user(0);
    env.claim(&keeper, series, policy, ta).unwrap();
    assert_eq!(env.balance(&ta), 1_000 * USDC);
    assert_eq!(env.pool_state().active_series, 0);
    let shares = env.position_state(&uw.pubkey()).shares;
    env.withdraw(&uw, uw_ta, shares).unwrap();
    assert_eq!(env.balance(&uw_ta), 20_000 * USDC);

    // A series never frozen can be voided too, and one with no policies unlocks at once.
    let empty = env.open_series(TSLA, SETTLE, SETTLE + 1_000).unwrap();
    env.warp_to(SETTLE + 1_000 + 2 * 86_400);
    env.void_series(&admin, empty).unwrap();
    assert_eq!(env.pool_state().active_series, 0);
}

#[test]
fn late_freeze_and_empty_pool_and_rogue_init_are_refused() {
    let mut env = Env::new();
    let series = env.open_series(NVDA, FREEZE, SETTLE).unwrap();
    // No underwriters: no cover, even if the premium would cover the payout.
    let (buyer, ta) = env.user(10_000 * USDC);
    expect_err(env.buy(&buyer, ta, series, BuyCoverArgs { premium: 2_000 * USDC, ..args(1) }), "EmptyPool");
    // The reference close cannot be set after the market reopens.
    env.warp_to(SETTLE);
    expect_err(env.mark_freeze(series, REF), "TooLate");

    // Only the program's upgrade authority can create a pool.
    let mut env = Env::new();
    let (mallory, _) = env.user(0);
    env.mint = {
        let m = solana_keypair::Keypair::new().pubkey();
        let mut a = env.svm.get_account(&env.mint).unwrap();
        a.lamports += 1;
        env.svm.set_account(m, a).unwrap();
        m
    };
    env.pool = common::pda(&[b"pool", env.mint.as_ref()]);
    env.vault = common::pda(&[b"vault", env.pool.as_ref()]);
    expect_err(env.init_pool_as(&mallory), "NotUpgradeAuthority");
    env.init_pool().unwrap();
}

#[test]
fn rotated_quote_signer() {
    let mut env = Env::new();
    funded(&mut env, 20_000 * USDC);
    let series = env.open_series(NVDA, FREEZE, SETTLE).unwrap();
    let new_key = SigningKey::from_bytes(&[9u8; 32]);
    let new_pk = Pubkey::new_from_array(new_key.verifying_key().to_bytes());
    let (mallory, _) = env.user(0);
    let i = Env::ix(
        gap_cover::accounts::AdminOnly { admin: mallory.pubkey(), pool: env.pool },
        gap_cover::instruction::SetRoles { settler: mallory.pubkey(), quote_signer: new_pk },
    );
    expect_err(env.send(&[i], &[&mallory]), "NotAdmin");
    let admin = env.admin.insecure_clone();
    let i = Env::ix(
        gap_cover::accounts::AdminOnly { admin: admin.pubkey(), pool: env.pool },
        gap_cover::instruction::SetRoles { settler: env.settler.pubkey(), quote_signer: new_pk },
    );
    env.send(&[i], &[&admin]).unwrap();
    let (buyer, ta) = env.user(1_000 * USDC);
    // Old key no longer accepted.
    expect_err(env.buy(&buyer, ta, series, args(1)), "WrongQuoteSigner");
    env.quote_key = new_key;
    env.buy(&buyer, ta, series, args(1)).unwrap();
}

/// Golden vector shared with packages/cover-client's quote encoder test.
#[test]
fn quote_golden_vector() {
    let k = |b: u8| Pubkey::new_from_array([b; 32]);
    let a = BuyCoverArgs {
        notional: 10_000_000_000,
        strike_bps: 1_000,
        width_bps: 500,
        premium: 12_345_678,
        expiry: 1_765_000_600,
        nonce: 42,
    };
    let m = quote_message(&k(1), &k(2), &k(3), &k(4), &NVDA, &a);
    let hex: String = m.iter().map(|b| format!("{b:02x}")).collect();
    assert_eq!(m.len(), 180);
    assert_eq!(
        hex,
        concat!(
            "554e46525a435631",
            "0101010101010101010101010101010101010101010101010101010101010101",
            "0202020202020202020202020202020202020202020202020202020202020202",
            "0303030303030303030303030303030303030303030303030303030303030303",
            "0404040404040404040404040404040404040404040404040404040404040404",
            "4e56444100000000",
            "00e40b5402000000",
            "e803",
            "f401",
            "4e61bc0000000000",
            "98c5336900000000",
            "2a00000000000000",
        )
    );
}
