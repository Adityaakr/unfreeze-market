// Turns simulateTransaction failures into plain English for the fix screen.
import { fromCode as klendFromCode } from "@kamino-finance/klend-sdk/dist/@codegen/klend/errors/index.js";
import { KAMINO_PROGRAM_ID } from "../config.js";

export const JUP_VAULTS_PROGRAM_ID = "jupr81YtYssSyPt8jbnGuiWon5f6x9TcDEFxYe3Bdzi";
export const JUP_SWAP_PROGRAM_ID = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
const TOKEN_PROGRAMS = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
]);

/** Plain-English messages for the protocol errors a weekend fix is likely to hit. */
const NAMED: Record<string, string> = {
  // Kamino
  PriceTooOld:
    "The lending market's price is too old to accept this action right now (the oracle is frozen). Try again when pricing resumes, or use a fix that does not need a fresh price.",
  PriceIsBiased:
    "The lending market's price feed is flagged as unreliable right now, so the market blocks this action.",
  PriceNotValid:
    "The lending market's price feed is not valid right now, so the market blocks this action.",
  InvalidOracleConfig:
    "The lending market's oracle could not be read, so the market blocks this action.",
  ObligationStale:
    "The loan needs a refresh before this action. Rebuild the transaction and try again.",
  ReserveStale:
    "The market needs a price refresh before this action. Rebuild the transaction and try again.",
  RepayTooSmall: "The repay amount is too small for this market. Repay a larger amount.",
  InsufficientLiquidity: "The market does not have enough liquidity for this action right now.",
  NetValueRemainingTooSmall:
    "This would leave a loan below the market's minimum size. Repay the full loan or less.",
  WorseLtvBlocked: "The market blocks actions that make the loan riskier.",
  ObligationInDeprecatedReserve: "The loan uses a reserve the market has deprecated.",
  ReserveObsolete: "This reserve is no longer active in the market.",
  DepositLimitExceeded: "The market's deposit limit for this collateral is reached.",
  BorrowLimitExceeded: "The market's borrow limit is reached.",
  FlashBorrowDisabled:
    "Flash loans are turned off for this reserve, so repay-with-collateral cannot run here.",
  FlashRepayNotFound: "The flash-loan repayment step is missing from the transaction.",
  // Jupiter Lend
  vaultInvalidOraclePrice:
    "Jupiter Lend's oracle price is not usable right now (prices are locked for the weekend), so the vault blocks this action.",
  vaultOracleNotValid:
    "Jupiter Lend's oracle is not valid right now, so the vault blocks this action.",
  vaultPositionAboveCF:
    "After this action the loan would still be above the vault's borrow limit. Repay more or add more collateral.",
  vaultPositionAboveLiquidationThreshold:
    "After this action the loan would still be liquidatable. Repay more or add more collateral.",
  vaultUserDebtTooLow:
    "This would leave debt below the vault's minimum. Repay the full loan or less.",
  vaultInvalidOperateAmount: "The amount is not valid for this vault.",
  // Jupiter swap
  SlippageToleranceExceeded:
    "The swap price moved past the 0.5% slippage limit. Re-quote and try again.",
};

function lowerFirst(s: string) {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

function namedMessage(name: string): string | null {
  return NAMED[name] ?? NAMED[lowerFirst(name)] ?? null;
}

/** Finds the program that failed from the logs. */
function failingProgram(logs: string[]): string | null {
  for (let i = logs.length - 1; i >= 0; i--) {
    const m = /^Program (\w+) failed/.exec(logs[i]!);
    if (m) return m[1]!;
  }
  return null;
}

export function explainFailure(err: unknown, logs: string[]): string {
  const text = JSON.stringify(err);
  // Anchor programs log "Error Code: <Name>. Error Number: N. Error Message: <msg>."
  for (const l of logs) {
    const m = /Error Code: (\w+)\. Error Number: \d+\. Error Message: (.+?)\.?$/.exec(l);
    if (m) return namedMessage(m[1]!) ?? `The lending program rejected the action: ${m[2]}.`;
  }
  if (
    /InsufficientFundsForFee|InsufficientFundsForRent/.test(text) ||
    /AccountNotFound/.test(text)
  ) {
    return "The wallet needs a little SOL to pay network fees and account rent.";
  }
  const prog = failingProgram(logs);
  const custom = /"Custom":(\d+)/.exec(text);
  if (custom) {
    const code = Number(custom[1]);
    if (prog === KAMINO_PROGRAM_ID) {
      const e = klendFromCode(code, logs) as { name: string; msg?: string } | null;
      if (e) return namedMessage(e.name) ?? `Kamino rejected the action: ${e.msg ?? e.name}.`;
    }
    if (prog && TOKEN_PROGRAMS.has(prog) && code === 1) {
      return "The wallet does not hold enough of the token for this amount.";
    }
    if (prog === JUP_SWAP_PROGRAM_ID && code === 6001) return NAMED.SlippageToleranceExceeded!;
  }
  if (logs.some((l) => /insufficient funds/i.test(l)))
    return "The wallet does not hold enough of the token for this amount.";
  if (logs.some((l) => /exceeded CUs meter|computational budget exceeded/i.test(l))) {
    return "The transaction ran out of compute. Try a smaller amount.";
  }
  if (/BlockhashNotFound/.test(text))
    return "The network rejected an expired blockhash. Rebuild and try again.";
  return `The transaction would fail${prog ? ` in program ${prog}` : ""}: ${text}.`;
}
