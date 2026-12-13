mod common;

use common::*;
use replica_lending::state::Protocol;
use replica_lending::ReserveParams;
use solana_keypair::Keypair;
use solana_signer::Signer as _;

fn err_has(r: Result<(), String>, what: &str) {
    let e = r.expect_err("expected the program to refuse");
    assert!(e.contains(what), "expected {what}, got:\n{e}");
}

#[test]
fn market_and_reserves_are_set_up() {
    let env = Env::new();
    let m = env.market_state();
    assert_eq!(m.admin, env.admin.pubkey());
    assert_eq!(m.keeper, env.keeper.pubkey());
    assert_eq!(m.quote_mint, env.usdc);
    assert_eq!(m.close_factor_bps, 2_000);
    assert_eq!(m.reserves[0].mint, env.mints[0]);
    assert_eq!(m.reserves[0].symbol, TSLA);
    assert_eq!(m.reserves[0].decimals, 8);
    assert_eq!(m.reserves[0].ltv_bps, 5_000);
    assert_eq!(m.reserves[1].vault, env.vault(1));
    assert_eq!(env.balance(&env.liquidity), 1_000_000 * USDC);
    let f = env.feed_state(0);
    assert_eq!(f.price, 400 * E8);
    assert_eq!(f.mint, env.mints[0]);
}

#[test]
fn deposit_borrow_up_to_ltv_then_refuse() {
    let mut env = Env::new();
    let u = env.borrower(10 * SHARE);
    env.deposit(&u, 0, 10 * SHARE).unwrap();
    assert_eq!(env.balance(&env.vault(0)), 10 * SHARE);
    assert_eq!(env.market_state().reserves[0].deposited, 10 * SHARE);
    // $4,000 of TSLAx at 50% LTV: $2,000 limit.
    env.borrow(&u, 2_000 * USDC).unwrap();
    assert_eq!(env.balance(&u.usdc), 2_000 * USDC);
    assert_eq!(env.obligation_state(&u.obligation).debt, 2_000 * USDC);
    assert_eq!(env.market_state().total_debt, 2_000 * USDC);
    err_has(env.borrow(&u, 1), "BorrowLimit");
    // Withdrawing any collateral now breaks the limit.
    err_has(env.withdraw(&u, 0, 1), "BorrowLimit");
}

#[test]
fn borrow_needs_every_collateral_feed() {
    let mut env = Env::new();
    let u = env.borrower(10 * SHARE);
    env.deposit(&u, 0, 10 * SHARE).unwrap();
    let i = env.borrow_ix(&u, 100 * USDC, false);
    err_has(env.send(&[i], &[&u.key]), "MissingFeeds");
}

#[test]
fn stale_oracle_refuses_borrow_until_the_keeper_posts() {
    let mut env = Env::new();
    let u = env.borrower(10 * SHARE);
    env.deposit(&u, 0, 10 * SHARE).unwrap();
    env.warp(3_601);
    err_has(env.borrow(&u, 100 * USDC), "StalePrice");
    env.crank();
    env.borrow(&u, 100 * USDC).unwrap();
}

#[test]
fn frozen_price_keeps_last_change_time() {
    let mut env = Env::new();
    let first = env.feed_state(0).last_change_ts;
    env.warp(600);
    env.post_price(0, 400 * E8, false).unwrap();
    let f = env.feed_state(0);
    assert_eq!(f.last_change_ts, first, "an unchanged price is a freeze");
    assert_eq!(f.publish_ts, env.now());
    assert!(!f.market_open);
    env.warp(600);
    env.post_price(0, 371 * E8, true).unwrap();
    let f = env.feed_state(0);
    assert_eq!(f.last_change_ts, env.now(), "the unfreeze moves the price");
    assert_eq!(f.price, 371 * E8);
}

#[test]
fn source_change_time_is_kept_but_never_in_the_future() {
    let mut env = Env::new();
    env.warp(7_200);
    // A mirror started mid-freeze: the source last changed two hours ago.
    env.post_price_src(0, 400 * E8, false, T0 + 60).unwrap();
    assert_eq!(env.feed_state(0).last_change_ts, T0 + 60);
    env.post_price_src(0, 400 * E8, false, env.now() + 999).unwrap();
    assert_eq!(env.feed_state(0).last_change_ts, env.now());
}

#[test]
fn only_the_keeper_posts_and_only_the_admin_lists() {
    let mut env = Env::new();
    let rogue = Keypair::new();
    env.svm.airdrop(&rogue.pubkey(), 1_000_000_000).unwrap();
    err_has(env.post_price_as(&rogue, 0, 1, true), "NotKeeper");
    let m = env.new_mint(anchor_spl::token_2022::spl_token_2022::ID, 8, Some(1.0));
    let p = ReserveParams { ltv_bps: 5_000, liq_threshold_bps: 6_500, liq_bonus_bps: 500 };
    err_has(env.add_reserve_as(&rogue, 2, *b"XXXx\0\0\0\0", m, p, E8), "NotAdmin");
    err_has(env.post_price(0, 0, true), "ZeroPrice");
}

#[test]
fn bad_risk_params_are_refused() {
    let mut env = Env::new();
    let m = env.new_mint(anchor_spl::token_2022::spl_token_2022::ID, 8, Some(1.0));
    let bad = ReserveParams { ltv_bps: 7_000, liq_threshold_bps: 6_500, liq_bonus_bps: 500 };
    err_has(env.add_reserve(2, *b"SPYx\0\0\0\0", m, bad, E8), "BadRiskParams");
}

#[test]
fn healthy_loans_cannot_be_liquidated() {
    let mut env = Env::new();
    let u = env.borrower(10 * SHARE);
    env.deposit(&u, 0, 10 * SHARE).unwrap();
    env.borrow(&u, 2_000 * USDC).unwrap();
    let (liq, lu, lc) = env.liquidator(0);
    // Health = 4,000 x 0.65 / 2,000 = 1.30.
    err_has(env.liquidate(&liq, lu, lc, u.obligation, 0, 100 * USDC), "Healthy");
}

#[test]
fn unfreeze_drop_liquidates_within_close_factor() {
    let mut env = Env::new();
    let u = env.borrower(10 * SHARE);
    env.deposit(&u, 0, 10 * SHARE).unwrap();
    env.borrow(&u, 2_000 * USDC).unwrap();
    // Weekend freeze: the price holds, the loan looks fine.
    env.warp(1_800);
    env.post_price(0, 400 * E8, false).unwrap();
    let (liq, lu, lc) = env.liquidator(0);
    err_has(env.liquidate(&liq, lu, lc, u.obligation, 0, 100 * USDC), "Healthy");
    // Unfreeze: -25% lands at once. Health = 3,000 x 0.65 / 2,000 = 0.975.
    env.post_price(0, 300 * E8, true).unwrap();
    err_has(env.liquidate(&liq, lu, lc, u.obligation, 0, 401 * USDC), "CloseFactor");
    env.liquidate(&liq, lu, lc, u.obligation, 0, 400 * USDC).unwrap();
    // 400 x 1.05 / 300 = 1.4 shares.
    assert_eq!(env.balance(&lc), 140_000_000);
    let o = env.obligation_state(&u.obligation);
    assert_eq!(o.debt, 1_600 * USDC);
    assert_eq!(o.deposits[0], 10 * SHARE - 140_000_000);
    assert_eq!(env.market_state().reserves[0].deposited, 10 * SHARE - 140_000_000);
    assert_eq!(env.balance(&env.liquidity), 1_000_000 * USDC - 1_600 * USDC);
}

#[test]
fn whole_position_liquidation_caps_seizure_at_collateral() {
    // Jupiter Lend style: the whole debt may be repaid.
    let mut env = Env::with(Protocol::Jupiter, 10_000, 0);
    let u = env.borrower(10 * SHARE);
    env.deposit(&u, 0, 10 * SHARE).unwrap();
    env.borrow(&u, 2_000 * USDC).unwrap();
    env.post_price(0, 150 * E8, true).unwrap();
    let (liq, lu, lc) = env.liquidator(0);
    env.liquidate(&liq, lu, lc, u.obligation, 0, 2_000 * USDC).unwrap();
    // Only 10 shares ($1,500) exist: seize all, repay 1,500 / 1.05.
    assert_eq!(env.balance(&lc), 10 * SHARE);
    let o = env.obligation_state(&u.obligation);
    assert_eq!(o.deposits[0], 0);
    assert_eq!(o.debt, 2_000 * USDC - 1_428_571_428);
}

#[test]
fn repay_from_any_wallet_is_capped_at_the_debt() {
    let mut env = Env::new();
    let u = env.borrower(10 * SHARE);
    env.deposit(&u, 0, 10 * SHARE).unwrap();
    env.borrow(&u, 1_000 * USDC).unwrap();
    env.repay(&u.key.insecure_clone(), u.usdc, u.obligation, 400 * USDC).unwrap();
    assert_eq!(env.obligation_state(&u.obligation).debt, 600 * USDC);
    // A friend repays the rest; the excess stays in their wallet.
    let (friend, fu, _) = env.liquidator(0);
    env.repay(&friend, fu, u.obligation, 5_000 * USDC).unwrap();
    assert_eq!(env.obligation_state(&u.obligation).debt, 0);
    assert_eq!(env.balance(&fu), 1_000_000 * USDC - 600 * USDC);
    err_has(env.repay(&friend, fu, u.obligation, 1), "NoDebt");
    assert_eq!(env.market_state().total_debt, 0);
    // With no debt the collateral comes back.
    env.withdraw(&u, 0, 10 * SHARE).unwrap();
    assert_eq!(env.balance(&u.coll[0]), 10 * SHARE);
}

#[test]
fn add_collateral_raises_the_limit_with_a_second_stock() {
    let mut env = Env::new();
    let u = env.borrower(10 * SHARE);
    env.deposit(&u, 0, 10 * SHARE).unwrap();
    env.borrow(&u, 2_000 * USDC).unwrap();
    env.deposit(&u, 1, 5 * SHARE).unwrap();
    // + $900 x 50% = $450 of room.
    env.borrow(&u, 450 * USDC).unwrap();
    err_has(env.borrow(&u, 1), "BorrowLimit");
}

#[test]
fn repay_with_collateral_sells_at_oracle_less_fee() {
    let mut env = Env::new();
    let u = env.borrower(10 * SHARE);
    env.deposit(&u, 0, 10 * SHARE).unwrap();
    env.borrow(&u, 2_000 * USDC).unwrap();
    // 2 shares x $400 x (1 - 0.5%) = $796.
    err_has(env.repay_with_collateral(&u, 0, 2 * SHARE, 797 * USDC), "Slippage");
    env.repay_with_collateral(&u, 0, 2 * SHARE, 796 * USDC).unwrap();
    let o = env.obligation_state(&u.obligation);
    assert_eq!(o.debt, 1_204 * USDC);
    assert_eq!(o.deposits[0], 8 * SHARE);
    // Selling more than the debt only takes what pays it: 1,204 / 398 shares.
    env.repay_with_collateral(&u, 0, 8 * SHARE, 1).unwrap();
    let o = env.obligation_state(&u.obligation);
    assert_eq!(o.debt, 0);
    assert_eq!(o.deposits[0], 8 * SHARE - 302_512_563);
}

#[test]
fn interest_accrues_on_touch() {
    let mut env = Env::with(Protocol::Kamino, 2_000, 1_000);
    let u = env.borrower(10 * SHARE);
    env.deposit(&u, 0, 10 * SHARE).unwrap();
    env.borrow(&u, 1_000 * USDC).unwrap();
    env.warp(365 * 86_400);
    env.crank();
    env.repay(&u.key.insecure_clone(), u.usdc, u.obligation, 1).unwrap();
    // 10% APR simple interest for a year: 100 USDC, minus the 1 base unit just repaid.
    assert_eq!(env.obligation_state(&u.obligation).debt, 1_100 * USDC - 1);
}

#[test]
fn others_cannot_move_a_borrowers_collateral_or_debt() {
    let mut env = Env::new();
    let u = env.borrower(10 * SHARE);
    env.deposit(&u, 0, 10 * SHARE).unwrap();
    let thief = env.borrower(0);
    // The thief signs for the victim's obligation with its own accounts.
    let mut i = env.borrow_ix(&thief, 100 * USDC, true);
    i.accounts[2].pubkey = u.obligation;
    let r = env.send(&[i], &[&thief.key]);
    assert!(r.is_err());
    let o = env.obligation_state(&u.obligation);
    assert_eq!(o.debt, 0);
}
