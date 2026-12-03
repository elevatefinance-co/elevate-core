/* Section 112 covers long-term gains on assets outside Section 112A. The
 * transaction records one cost and one improvement total. It cannot establish
 * the original and indexed bases needed under Section 48 and the second
 * proviso to Section 112(1)(a) of the Income-tax Act, 1961. */

import { SECTIONS, FINANCE_ACTS } from '../citations/index.js';
import type { AssessmentYear, Citation } from '../types/citation.js';
import type { ComputationResult, ComputationStep } from '../types/result.js';
import { ENGINE_VERSION } from '../types/result.js';
import { dedupeCitations } from '../types/citation.js';
import { isPostSplitDate } from './split-date.js';
import type { OtherAssetTxn } from './shared.js';

const LTCG_112_POST_SPLIT_RATE_NO_INDEX = 0.125;

function netGain(txn: OtherAssetTxn): number {
  const expenses = txn.transferExpenses ?? 0;
  const improvement = txn.improvementCost ?? 0;
  return txn.saleConsideration - txn.acquisitionCost - expenses - improvement;
}

function sumClaimedExemptions(txn: OtherAssetTxn): number {
  return txn.exemptionsClaimed?.reduce((sum, row) => sum + (row.amount ?? 0), 0) ?? 0;
}

export type ComputeLtcg112Args = {
  readonly transactions: readonly OtherAssetTxn[];
  readonly ay: AssessmentYear;
  readonly isResidentIndividualOrHuf?: boolean;
};

export function computeLtcg112({
  transactions,
  ay,
  isResidentIndividualOrHuf,
}: ComputeLtcg112Args): ComputationResult<number> {
  const steps: ComputationStep[] = [];
  let totalTax = 0;

  for (const txn of transactions) {
    const isProperty =
      txn.assetType === 'IMMOVABLE_PROPERTY_LAND' ||
      txn.assetType === 'IMMOVABLE_PROPERTY_BUILDING';
    if (
      !isPostSplitDate(txn.saleDate) ||
      (isProperty && isResidentIndividualOrHuf !== false && !isPostSplitDate(txn.purchaseDate))
    ) {
      throw new RangeError(
        'Section 112 requires CA review of acquisition and improvement costs, indexation and the applicable tax before a final calculation.',
      );
    }
    const grossGain = netGain(txn);
    if (grossGain < 0)
      throw new RangeError(
        'A long-term capital loss requires CA review for set-off or carry-forward.',
      );
    const exemption = sumClaimedExemptions(txn);
    const taxableGain = Math.max(0, grossGain - exemption);
    if (taxableGain === 0) continue;

    const rate = LTCG_112_POST_SPLIT_RATE_NO_INDEX;
    const tax = Math.round(taxableGain * rate);
    totalTax += tax;

    const txnCitations: Citation[] = [SECTIONS.SEC_112, FINANCE_ACTS.FA_2024];
    steps.push({
      label: `LTCG. ${txn.assetDescription ?? txn.assetType.toLowerCase()} (from 23-Jul-2024)`,
      formula: `(sale - cost - expenses - improvement - exemption) x ${(rate * 100).toFixed(1)}%`,
      inputs: {
        saleConsideration: txn.saleConsideration,
        acquisitionCost: txn.acquisitionCost,
        improvementCost: txn.improvementCost ?? 0,
        transferExpenses: txn.transferExpenses ?? 0,
        exemption,
        taxableGain,
        rate,
      },
      output: tax,
      citations: txnCitations,
    });
  }

  if (steps.length === 0) {
    steps.push({
      label: 'No taxable LTCG under Section 112',
      formula: 'sum(gains) = 0',
      inputs: { transactions: transactions.length },
      output: 0,
      citations: [SECTIONS.SEC_112],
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
