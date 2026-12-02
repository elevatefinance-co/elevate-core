/* Section 111A. Short-Term Capital Gains on STT-paid listed equity (and equity-oriented mutual funds).
 * The only STCG category in the Act that carries a concessional rate; every other short-term gain goes at slab.
 *
 * Rate timeline:
 *   - Pre-23-Jul-2024: 15% flat (original Section 111A text)
 *   - From 23-Jul-2024: 20% flat (amended by Finance (No. 2) Act 2024 to narrow the gap with 112A LTCG rate)
 *
 * Holding period cut-off: 12 months for listed equity. The caller is responsible for classifying a transaction
 * as STCG vs LTCG before routing it here; this module assumes every input is already known to be STCG. */

import { sectionCitation } from '../citations/sections.js';
import { SECTIONS, FINANCE_ACTS } from '../citations/index.js';
import type { AssessmentYear } from '../types/citation.js';
import type { ComputationResult, ComputationStep } from '../types/result.js';
import { ENGINE_VERSION } from '../types/result.js';
import { dedupeCitations } from '../types/citation.js';
import { isPostSplitDate } from './split-date.js';
import type { ListedEquityTxn } from './shared.js';

const STCG_111A_PRE_SPLIT_RATE = 0.15;
const STCG_111A_POST_SPLIT_RATE = 0.2;

function netGain(txn: ListedEquityTxn): number {
  const expenses = txn.transferExpenses ?? 0;
  return txn.saleConsideration - txn.acquisitionCost - expenses;
}

export type ComputeStcg111AArgs = {
  readonly transactions: readonly ListedEquityTxn[];
  readonly ay: AssessmentYear;
};

export function computeStcg111A({
  transactions,
  ay,
}: ComputeStcg111AArgs): ComputationResult<number> {
  const steps: ComputationStep[] = [];

  const hasLoss = transactions.some((txn) => netGain(txn) < 0);
  if (hasLoss) {
    /* Section 111A can net these amounts only after confirming the filed year and rate. */
    const firstYear = Number(ay.slice(2, 6));
    const start = `${firstYear - 1}-04-01`;
    const end = `${firstYear}-04-01`;
    const postSplit = transactions[0] && isPostSplitDate(transactions[0].saleDate);
    if (
      (ay !== 'AY2025-26' && ay !== 'AY2026-27') ||
      transactions.some((txn) => {
        const date = new Date(txn.saleDate);
        return (
          !/^\d{4}-\d{2}-\d{2}$/.test(txn.saleDate) ||
          !Number.isFinite(date.getTime()) ||
          date.toISOString().slice(0, 10) !== txn.saleDate ||
          txn.saleDate < start ||
          txn.saleDate >= end ||
          isPostSplitDate(txn.saleDate) !== postSplit ||
          !Number.isSafeInteger(netGain(txn))
        );
      })
    )
      throw new RangeError(
        'Capital losses across years or rates, or without a verified sale date and amount, require CA review.',
      );
  }
  let preSplitGain = 0;
  let postSplitGain = 0;
  for (const txn of transactions) {
    const gain = netGain(txn);
    if (isPostSplitDate(txn.saleDate)) postSplitGain += gain;
    else preSplitGain += gain;
  }

  if (
    hasLoss &&
    (!Number.isSafeInteger(preSplitGain + postSplitGain) || preSplitGain + postSplitGain < 0)
  ) {
    throw new RangeError(
      'An unused short-term capital loss requires CA review for set-off or carry-forward.',
    );
  }

  let totalTax = 0;

  if (preSplitGain > 0) {
    const tax = Math.round(preSplitGain * STCG_111A_PRE_SPLIT_RATE);
    totalTax += tax;
    steps.push({
      label: 'STCG. Listed equity (pre 23-Jul-2024) @ 15%',
      formula: 'gain x 0.15',
      inputs: { gain: preSplitGain, rate: STCG_111A_PRE_SPLIT_RATE },
      output: tax,
      citations: [SECTIONS.SEC_111A],
    });
  }

  if (postSplitGain > 0) {
    const tax = Math.round(postSplitGain * STCG_111A_POST_SPLIT_RATE);
    totalTax += tax;
    steps.push({
      label: 'STCG. Listed equity (from 23-Jul-2024) @ 20%',
      formula: 'gain x 0.20',
      inputs: { gain: postSplitGain, rate: STCG_111A_POST_SPLIT_RATE },
      output: tax,
      citations: [SECTIONS.SEC_111A, FINANCE_ACTS.FA_2024],
    });
  }

  if (steps.length === 0) {
    steps.push({
      label: 'No taxable STCG under Section 111A',
      formula: 'sum(gains) = 0',
      inputs: { transactions: transactions.length },
      output: 0,
      citations: [SECTIONS.SEC_111A],
    });
  }

  if (hasLoss) {
    const setOff = sectionCitation(
      '70',
      '2',
      undefined,
      'Current-year set-off of short-term capital loss',
    );
    steps.push({
      label: 'Current-year listed equity loss set-off under Section 70(2)',
      formula: 'Eligible gains less losses in the same Section 111A rate band',
      inputs: { transactions: transactions.length, netGain: preSplitGain + postSplitGain },
      output: 0,
      citations: [setOff],
    });
  }
  const allCitations = dedupeCitations(steps.flatMap((step) => step.citations));

  return {
    value: totalTax,
    steps,
    citations: allCitations,
    ay,
    engineVersion: ENGINE_VERSION,
  };
}
