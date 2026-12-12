//! Signed quotes. The server signs a fixed 180-byte message with its ed25519
//! quote key; the buyer's transaction carries that signature in an Ed25519
//! precompile instruction placed directly before buy_cover. The precompile
//! checks the signature; this module checks that the precompile checked the
//! right key over the right bytes.

use anchor_lang::prelude::*;
use solana_instructions_sysvar::{load_current_index_checked, load_instruction_at_checked};

use crate::error::CoverError;
use crate::state::Stock;

pub const DOMAIN: &[u8; 8] = b"UNFRZCV1";
pub const QUOTE_LEN: usize = 8 + 32 * 4 + 8 + 8 + 2 + 2 + 8 + 8 + 8;

pub const ED25519_PROGRAM_ID: Pubkey = pubkey!("Ed25519SigVerify111111111111111111111111111");

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct BuyCoverArgs {
    pub notional: u64,
    pub strike_bps: u16,
    pub width_bps: u16,
    pub premium: u64,
    /// Unix seconds after which the quote is refused.
    pub expiry: i64,
    /// Per-buyer quote number; part of the policy address, so a quote buys once.
    pub nonce: u64,
}

#[allow(clippy::too_many_arguments)]
pub fn quote_message(
    program: &Pubkey,
    pool: &Pubkey,
    series: &Pubkey,
    buyer: &Pubkey,
    stock: &Stock,
    a: &BuyCoverArgs,
) -> [u8; QUOTE_LEN] {
    let mut m = [0u8; QUOTE_LEN];
    let mut o = 0;
    let mut put = |b: &[u8]| {
        m[o..o + b.len()].copy_from_slice(b);
        o += b.len();
    };
    put(DOMAIN);
    put(program.as_ref());
    put(pool.as_ref());
    put(series.as_ref());
    put(buyer.as_ref());
    put(stock);
    put(&a.notional.to_le_bytes());
    put(&a.strike_bps.to_le_bytes());
    put(&a.width_bps.to_le_bytes());
    put(&a.premium.to_le_bytes());
    put(&a.expiry.to_le_bytes());
    put(&a.nonce.to_le_bytes());
    m
}

fn u16_at(d: &[u8], at: usize) -> Result<u16> {
    let b = d.get(at..at + 2).ok_or(error!(CoverError::MalformedSignature))?;
    Ok(u16::from_le_bytes([b[0], b[1]]))
}

/// Require that the instruction before this one is an Ed25519 precompile
/// instruction with exactly one signature, by `signer`, over `message`, all
/// data inside that instruction.
pub fn verify_prior_ed25519(ix_sysvar: &AccountInfo, signer: &Pubkey, message: &[u8]) -> Result<()> {
    let current = load_current_index_checked(ix_sysvar)? as usize;
    require!(current > 0, CoverError::MissingSignature);
    let ix = load_instruction_at_checked(current - 1, ix_sysvar)
        .map_err(|_| error!(CoverError::MissingSignature))?;
    require_keys_eq!(ix.program_id, ED25519_PROGRAM_ID, CoverError::MissingSignature);
    let d = &ix.data;
    // [count u8][pad u8] then one 14-byte offsets record.
    require!(d.len() >= 16 && d[0] == 1, CoverError::MalformedSignature);
    let sig_off = u16_at(d, 2)? as usize;
    let sig_ix = u16_at(d, 4)?;
    let pk_off = u16_at(d, 6)? as usize;
    let pk_ix = u16_at(d, 8)?;
    let msg_off = u16_at(d, 10)? as usize;
    let msg_len = u16_at(d, 12)? as usize;
    let msg_ix = u16_at(d, 14)?;
    require!(
        sig_ix == u16::MAX && pk_ix == u16::MAX && msg_ix == u16::MAX,
        CoverError::MalformedSignature
    );
    require!(d.len() >= sig_off + 64, CoverError::MalformedSignature);
    let pk = d.get(pk_off..pk_off + 32).ok_or(error!(CoverError::MalformedSignature))?;
    require!(pk == signer.as_ref(), CoverError::WrongQuoteSigner);
    let msg = d
        .get(msg_off..msg_off + msg_len)
        .ok_or(error!(CoverError::MalformedSignature))?;
    require!(msg == message, CoverError::QuoteMismatch);
    Ok(())
}
