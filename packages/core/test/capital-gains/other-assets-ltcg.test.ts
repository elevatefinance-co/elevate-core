/* Section 112 ordinary gains and the limits of the transaction's single cost basis. */

import { computeLtcg112 } from '../../src/capital-gains/other-assets-ltcg.js';
import { SECTIONS, FINANCE_ACTS } from '../../src/citations/index.js';
import type { OtherAssetTxn } from '../../src/capital-gains/shared.js';

const ASSESSMENT_YEAR = 'AY2025-26' as const;

/* FY 2006-07 CII 122, FY 2016-17 CII 264, FY 2024-25 CII 363.
 * The missing improvement year changes the old-law tax from 20,140 to 24,045.
 * Both are below the new-law 45,725. */
const property: OtherAssetTxn = {
  assetType: 'IMMOVABLE_PROPERTY_LAND',
  purchaseDate: '2006-05-01',
  saleDate: '2024-08-01',
  saleConsideration: 500_000,
  acquisitionCost: 122_000,
  improvementCost: 12_200,
};
function unverifiedProperty(txn: OtherAssetTxn, resident?: boolean) {
  return () =>
    computeLtcg112({
      transactions: [txn],
      ay: ASSESSMENT_YEAR,
      ...(resident === undefined ? {} : { isResidentIndividualOrHuf: resident }),
    });
}

describe('computeLtcg112', () => {
  it('refers a pre-split property gain with unknown indexed costs', () => {
    expect(unverifiedProperty({ ...property, saleDate: '2024-07-22' }, true)).toThrow(
      /Section 112 requires CA review/,
    );
  });

  it('should apply 12.5 percent to a post-split sale by default (no indexation)', () => {
    const transactions: OtherAssetTxn[] = [
      {
        assetType: 'UNLISTED_EQUITY',
        saleDate: '2024-09-01',
        purchaseDate: '2022-09-01',
        saleConsideration: 1_000_000,
        acquisitionCost: 500_000,
      },
    ];
    const result = computeLtcg112({
      transactions,
      ay: ASSESSMENT_YEAR,
      isResidentIndividualOrHuf: false,
    });
    expect(result.value).toBe(Math.round(500_000 * 0.125));
  });

  it('refers eligible resident property with a saved selection and undated improvement', () => {
    expect(unverifiedProperty({ ...property, indexationOptIn: true }, true)).toThrow(
      /Section 112 requires CA review/,
    );
  });

  it('should deny the indexation option to a non-resident even on pre-23-Jul land', () => {
    const transactions: OtherAssetTxn[] = [
      {
        assetType: 'IMMOVABLE_PROPERTY_LAND',
        saleDate: '2024-09-01',
        purchaseDate: '2018-06-01',
        saleConsideration: 10_000_000,
        acquisitionCost: 7_000_000,
        indexationOptIn: true,
      },
    ];
    const result = computeLtcg112({
      transactions,
      ay: ASSESSMENT_YEAR,
      isResidentIndividualOrHuf: false,
    });
    expect(result.value).toBe(Math.round(3_000_000 * 0.125));
  });

  it('should deny the indexation option for non-land/building (e.g. unlisted equity) even when the resident flag is true', () => {
    const transactions: OtherAssetTxn[] = [
      {
        assetType: 'UNLISTED_EQUITY',
        saleDate: '2024-09-01',
        purchaseDate: '2018-06-01',
        saleConsideration: 1_000_000,
        acquisitionCost: 500_000,
        indexationOptIn: true,
      },
    ];
    const result = computeLtcg112({
      transactions,
      ay: ASSESSMENT_YEAR,
      isResidentIndividualOrHuf: true,
    });
    expect(result.value).toBe(Math.round(500_000 * 0.125));
  });

  it('should subtract claimed Section 54 / 54F exemptions from the gain before applying the rate', () => {
    const transactions: OtherAssetTxn[] = [
      {
        assetType: 'IMMOVABLE_PROPERTY_BUILDING',
        saleDate: '2024-09-01',
        purchaseDate: '2018-06-01',
        saleConsideration: 10_000_000,
        acquisitionCost: 5_000_000,
        exemptionsClaimed: [{ section: '54', amount: 3_000_000 }],
      },
    ];
    const result = computeLtcg112({
      transactions,
      ay: ASSESSMENT_YEAR,
      isResidentIndividualOrHuf: false,
    });
    const taxableGain = 5_000_000 - 3_000_000;
    expect(result.value).toBe(Math.round(taxableGain * 0.125));
  });

  it('should subtract improvementCost and transferExpenses before applying the rate', () => {
    const transactions: OtherAssetTxn[] = [
      {
        assetType: 'IMMOVABLE_PROPERTY_BUILDING',
        saleDate: '2024-09-01',
        purchaseDate: '2018-06-01',
        saleConsideration: 10_000_000,
        acquisitionCost: 4_000_000,
        improvementCost: 1_000_000,
        transferExpenses: 200_000,
      },
    ];
    const result = computeLtcg112({
      transactions,
      ay: ASSESSMENT_YEAR,
      isResidentIndividualOrHuf: false,
    });
    const grossGain = 10_000_000 - 4_000_000 - 1_000_000 - 200_000;
    expect(result.value).toBe(Math.round(grossGain * 0.125));
  });

  it('should return zero with a default step for empty input', () => {
    const result = computeLtcg112({ transactions: [], ay: ASSESSMENT_YEAR });
    expect(result.value).toBe(0);
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0]?.label).toMatch(/No taxable LTCG/);
  });

  it('requires review for the residual loss on an ordinary asset', () => {
    const transactions: OtherAssetTxn[] = [
      {
        assetType: 'GOLD_OR_JEWELLERY',
        saleDate: '2024-09-01',
        purchaseDate: '2018-09-01',
        saleConsideration: 100_000,
        acquisitionCost: 200_000,
      },
    ];
    expect(() =>
      computeLtcg112({ transactions, ay: ASSESSMENT_YEAR, isResidentIndividualOrHuf: false }),
    ).toThrow(/long-term capital loss requires CA review/);
  });

  it('should cite Section 112 on every computation', () => {
    const transactions: OtherAssetTxn[] = [
      {
        assetType: 'IMMOVABLE_PROPERTY_LAND',
        saleDate: '2024-08-01',
        purchaseDate: '2018-06-01',
        saleConsideration: 10_000_000,
        acquisitionCost: 5_000_000,
      },
    ];
    const result = computeLtcg112({
      transactions,
      ay: ASSESSMENT_YEAR,
      isResidentIndividualOrHuf: false,
    });
    const hasSection112 = result.citations.some(
      (citation) => citation.kind === 'section' && citation.section === '112',
    );
    expect(hasSection112).toBe(true);
  });

  it('should cite the amending Finance Act for a post-split computation', () => {
    const transactions: OtherAssetTxn[] = [
      {
        assetType: 'UNLISTED_EQUITY',
        saleDate: '2024-09-01',
        purchaseDate: '2022-09-01',
        saleConsideration: 1_000_000,
        acquisitionCost: 500_000,
      },
    ];
    const result = computeLtcg112({
      transactions,
      ay: ASSESSMENT_YEAR,
      isResidentIndividualOrHuf: false,
    });
    const hasFa2024 = result.citations.some(
      (citation) => citation.kind === 'finance-act' && citation.year === 2024,
    );
    const hasCirc = result.citations.some(
      (citation) => citation.kind === 'circular' && citation.number === '12/2024',
    );
    expect(hasFa2024).toBe(true);
    expect(hasCirc).toBe(false);
  });

  it('requires review when a zero nominal gain may be an indexed loss on a pre-split sale', () => {
    expect(
      unverifiedProperty({ ...property, saleDate: '2024-07-22', saleConsideration: 134_200 }, true),
    ).toThrow(/Section 112 requires CA review/);
  });
});

describe('computeLtcg112. Mutation-killer assertions', () => {
  it('should sum exemptionsClaimed entries (not produce an empty array placeholder) before subtracting', () => {
    const transactions: OtherAssetTxn[] = [
      {
        assetType: 'IMMOVABLE_PROPERTY_BUILDING',
        saleDate: '2024-09-01',
        purchaseDate: '2018-06-01',
        saleConsideration: 10_000_000,
        acquisitionCost: 5_000_000,
        exemptionsClaimed: [
          { section: '54', amount: 1_500_000 },
          { section: '54EC', amount: 500_000 },
        ],
      },
    ];
    const result = computeLtcg112({
      transactions,
      ay: ASSESSMENT_YEAR,
      isResidentIndividualOrHuf: false,
    });
    const taxableGain = 5_000_000 - 1_500_000 - 500_000;
    expect(result.value).toBe(Math.round(taxableGain * 0.125));
    expect(result.steps[0]?.inputs).toMatchObject({
      exemption: 2_000_000,
      taxableGain,
    });
  });

  it('requires the missing residence to be established for pre-cutoff property', () => {
    expect(unverifiedProperty({ ...property, indexationOptIn: true })).toThrow(
      /Section 112 requires CA review/,
    );
  });

  it('should skip a transaction whose gross gain is exactly zero (grossGain <= 0 boundary at zero)', () => {
    const transactions: OtherAssetTxn[] = [
      {
        assetType: 'GOLD_OR_JEWELLERY',
        saleDate: '2024-09-01',
        purchaseDate: '2018-09-01',
        saleConsideration: 100_000,
        acquisitionCost: 100_000,
      },
    ];
    const result = computeLtcg112({
      transactions,
      ay: ASSESSMENT_YEAR,
      isResidentIndividualOrHuf: false,
    });
    expect(result.value).toBe(0);
    expect(result.steps[0]?.label).toBe('No taxable LTCG under Section 112');
  });

  it('should skip a transaction whose taxable gain is exactly zero after exemption (taxableGain <= 0 boundary at zero)', () => {
    const transactions: OtherAssetTxn[] = [
      {
        assetType: 'IMMOVABLE_PROPERTY_BUILDING',
        saleDate: '2024-09-01',
        purchaseDate: '2018-06-01',
        saleConsideration: 10_000_000,
        acquisitionCost: 5_000_000,
        exemptionsClaimed: [{ section: '54', amount: 5_000_000 }],
      },
    ];
    const result = computeLtcg112({
      transactions,
      ay: ASSESSMENT_YEAR,
      isResidentIndividualOrHuf: false,
    });
    expect(result.value).toBe(0);
    expect(result.steps[0]?.label).toBe('No taxable LTCG under Section 112');
  });

  it('applies the comparison to a resident building with a saved false selection', () => {
    expect(
      unverifiedProperty(
        { ...property, assetType: 'IMMOVABLE_PROPERTY_BUILDING', indexationOptIn: false },
        true,
      ),
    ).toThrow(/Section 112 requires CA review/);
  });

  it('should deny the indexation option when purchase date is on or after 23-Jul-2024 (boundary)', () => {
    const transactions: OtherAssetTxn[] = [
      {
        assetType: 'IMMOVABLE_PROPERTY_LAND',
        saleDate: '2024-09-01',
        purchaseDate: '2024-07-23',
        saleConsideration: 10_000_000,
        acquisitionCost: 7_000_000,
        indexationOptIn: true,
      },
    ];
    const result = computeLtcg112({
      transactions,
      ay: ASSESSMENT_YEAR,
      isResidentIndividualOrHuf: true,
    });
    expect(result.value).toBe(Math.round(3_000_000 * 0.125));
    const indexationStep = result.steps.find((step) => step.label.includes('indexation option'));
    expect(indexationStep).toBeUndefined();
  });

  it('requires the comparison for a purchase one day before the acquisition cutoff', () => {
    expect(
      unverifiedProperty({ ...property, purchaseDate: '2024-07-22', indexationOptIn: true }, true),
    ).toThrow(/Section 112 requires CA review/);
  });

  it('refers pre-split ordinary assets with an unverified basis even when the historical checkbox is false', () => {
    expect(
      unverifiedProperty(
        {
          ...property,
          assetType: 'GOLD_OR_JEWELLERY',
          saleDate: '2024-06-01',
          indexationOptIn: false,
        },
        false,
      ),
    ).toThrow(/Section 112 requires CA review/);
  });

  it('should cite Section 112 and its amending Finance Act on a supported post-split transaction', () => {
    const transactions: OtherAssetTxn[] = [
      {
        assetType: 'UNLISTED_EQUITY',
        saleDate: '2024-09-01',
        purchaseDate: '2022-09-01',
        saleConsideration: 1_000_000,
        acquisitionCost: 500_000,
      },
    ];
    const result = computeLtcg112({
      transactions,
      ay: ASSESSMENT_YEAR,
      isResidentIndividualOrHuf: false,
    });
    expect(result.steps[0]?.citations).toEqual([SECTIONS.SEC_112, FINANCE_ACTS.FA_2024]);
  });

  it('refers the first day on which both tax computations apply', () => {
    expect(unverifiedProperty({ ...property, saleDate: '2024-07-23' }, true)).toThrow(
      /Section 112 requires CA review/,
    );
  });

  it('should produce a label with assetType.toLowerCase() when assetDescription is missing (and contain "(from 23-Jul-2024)")', () => {
    const transactions: OtherAssetTxn[] = [
      {
        assetType: 'GOLD_OR_JEWELLERY',
        saleDate: '2024-09-01',
        purchaseDate: '2020-09-01',
        saleConsideration: 1_000_000,
        acquisitionCost: 600_000,
      },
    ];
    const result = computeLtcg112({
      transactions,
      ay: ASSESSMENT_YEAR,
      isResidentIndividualOrHuf: false,
    });
    expect(result.steps[0]?.label).toBe('LTCG. gold_or_jewellery (from 23-Jul-2024)');
  });

  it('should produce a label using assetDescription verbatim when supplied (??-fallback path is skipped)', () => {
    const transactions: OtherAssetTxn[] = [
      {
        assetType: 'GOLD_OR_JEWELLERY',
        assetDescription: '24K Gold Bars',
        saleDate: '2024-09-01',
        purchaseDate: '2020-09-01',
        saleConsideration: 1_000_000,
        acquisitionCost: 600_000,
      },
    ];
    const result = computeLtcg112({
      transactions,
      ay: ASSESSMENT_YEAR,
      isResidentIndividualOrHuf: false,
    });
    expect(result.steps[0]?.label).toBe('LTCG. 24K Gold Bars (from 23-Jul-2024)');
  });

  it('refers a pre-split unlisted security that requires a separate basis and treatment', () => {
    expect(
      unverifiedProperty(
        { ...property, assetType: 'UNLISTED_EQUITY', saleDate: '2024-06-01' },
        false,
      ),
    ).toThrow(/Section 112 requires CA review/);
  });

  it('does not assume an invalid acquisition date rules out grandfathering', () => {
    expect(unverifiedProperty({ ...property, purchaseDate: 'unknown' }, true)).toThrow(
      /Section 112 requires CA review/,
    );
  });

  it('should write the rate in the formula as percent x 100 (multiplication, not division) - 12.5% post-split path', () => {
    const transactions: OtherAssetTxn[] = [
      {
        assetType: 'UNLISTED_EQUITY',
        saleDate: '2024-09-01',
        purchaseDate: '2022-09-01',
        saleConsideration: 1_000_000,
        acquisitionCost: 500_000,
      },
    ];
    const result = computeLtcg112({
      transactions,
      ay: ASSESSMENT_YEAR,
      isResidentIndividualOrHuf: false,
    });
    expect(result.steps[0]?.formula).toBe(
      '(sale - cost - expenses - improvement - exemption) x 12.5%',
    );
  });

  it('preserves an entered claim for independent review of indexed improvement costs', () => {
    const txn = Object.freeze({
      ...property,
      indexationOptIn: true,
      exemptionsClaimed: [{ section: '54', amount: 5000 }],
    });
    expect(unverifiedProperty(txn, true)).toThrow(/CA review/);
    expect(txn.acquisitionCost).toBe(122_000);
    expect(txn.improvementCost).toBe(12_200);
    expect(txn.exemptionsClaimed[0]?.amount).toBe(5_000);
  });

  it('should record improvementCost = 0 (not falsy short-circuit) when caller omits it, and pass through actual values otherwise', () => {
    const withoutImprovement: OtherAssetTxn[] = [
      {
        assetType: 'IMMOVABLE_PROPERTY_BUILDING',
        saleDate: '2024-09-01',
        purchaseDate: '2018-06-01',
        saleConsideration: 10_000_000,
        acquisitionCost: 5_000_000,
      },
    ];
    const withImprovement: OtherAssetTxn[] = [
      {
        assetType: 'IMMOVABLE_PROPERTY_BUILDING',
        saleDate: '2024-09-01',
        purchaseDate: '2018-06-01',
        saleConsideration: 10_000_000,
        acquisitionCost: 5_000_000,
        improvementCost: 250_000,
      },
    ];
    const resultWithout = computeLtcg112({
      transactions: withoutImprovement,
      isResidentIndividualOrHuf: false,
      ay: ASSESSMENT_YEAR,
    });
    const resultWith = computeLtcg112({
      transactions: withImprovement,
      isResidentIndividualOrHuf: false,
      ay: ASSESSMENT_YEAR,
    });
    expect(resultWithout.steps[0]?.inputs).toMatchObject({
      improvementCost: 0,
    });
    expect(resultWith.steps[0]?.inputs).toMatchObject({
      improvementCost: 250_000,
    });
  });

  it('should record transferExpenses = 0 (not falsy short-circuit) when caller omits it, and pass through actual values otherwise', () => {
    const withoutExpenses: OtherAssetTxn[] = [
      {
        assetType: 'IMMOVABLE_PROPERTY_BUILDING',
        saleDate: '2024-09-01',
        purchaseDate: '2018-06-01',
        saleConsideration: 10_000_000,
        acquisitionCost: 5_000_000,
      },
    ];
    const withExpenses: OtherAssetTxn[] = [
      {
        assetType: 'IMMOVABLE_PROPERTY_BUILDING',
        saleDate: '2024-09-01',
        purchaseDate: '2018-06-01',
        saleConsideration: 10_000_000,
        acquisitionCost: 5_000_000,
        transferExpenses: 75_000,
      },
    ];
    const resultWithout = computeLtcg112({
      transactions: withoutExpenses,
      isResidentIndividualOrHuf: false,
      ay: ASSESSMENT_YEAR,
    });
    const resultWith = computeLtcg112({
      transactions: withExpenses,
      isResidentIndividualOrHuf: false,
      ay: ASSESSMENT_YEAR,
    });
    expect(resultWithout.steps[0]?.inputs).toMatchObject({
      transferExpenses: 0,
    });
    expect(resultWith.steps[0]?.inputs).toMatchObject({
      transferExpenses: 75_000,
    });
  });

  it('should emit the no-taxable default step with exact label, formula, inputs, and Section 112 citation when no txn produces a gain', () => {
    const result = computeLtcg112({ transactions: [], ay: ASSESSMENT_YEAR });
    expect(result.steps[0]).toMatchObject({
      label: 'No taxable LTCG under Section 112',
      formula: 'sum(gains) = 0',
      inputs: { transactions: 0 },
      output: 0,
    });
    expect(result.steps[0]?.citations).toEqual([SECTIONS.SEC_112]);
  });

  it('should record transactions count in default step inputs (not empty) for zero-gain transactions', () => {
    const transactions: OtherAssetTxn[] = [
      {
        assetType: 'GOLD_OR_JEWELLERY',
        saleDate: '2024-09-01',
        purchaseDate: '2018-09-01',
        saleConsideration: 200_000,
        acquisitionCost: 200_000,
      },
      {
        assetType: 'UNLISTED_EQUITY',
        saleDate: '2024-09-01',
        purchaseDate: '2022-09-01',
        saleConsideration: 100_000,
        acquisitionCost: 100_000,
      },
    ];
    const result = computeLtcg112({
      transactions,
      ay: ASSESSMENT_YEAR,
      isResidentIndividualOrHuf: false,
    });
    expect(result.steps[0]?.inputs).toEqual({ transactions: 2 });
  });

  it('should NOT push the no-taxable default step when at least one txn produces a per-txn step (kills steps.length === 0 -> true mutant)', () => {
    const transactions: OtherAssetTxn[] = [
      {
        assetType: 'UNLISTED_EQUITY',
        saleDate: '2024-09-01',
        purchaseDate: '2022-09-01',
        saleConsideration: 1_000_000,
        acquisitionCost: 500_000,
      },
    ];
    const result = computeLtcg112({
      transactions,
      ay: ASSESSMENT_YEAR,
      isResidentIndividualOrHuf: false,
    });
    expect(result.steps).toHaveLength(1);
    const hasNoTaxableStep = result.steps.some(
      (step) => step.label === 'No taxable LTCG under Section 112',
    );
    expect(hasNoTaxableStep).toBe(false);
  });

  it('should emit the per-txn step inputs object with the full canonical key set (not an empty object)', () => {
    const transactions: OtherAssetTxn[] = [
      {
        assetType: 'IMMOVABLE_PROPERTY_BUILDING',
        saleDate: '2024-09-01',
        purchaseDate: '2018-06-01',
        saleConsideration: 10_000_000,
        acquisitionCost: 4_000_000,
        improvementCost: 500_000,
        transferExpenses: 100_000,
        exemptionsClaimed: [{ section: '54', amount: 1_000_000 }],
      },
    ];
    const result = computeLtcg112({
      transactions,
      ay: ASSESSMENT_YEAR,
      isResidentIndividualOrHuf: false,
    });
    const grossGain = 10_000_000 - 4_000_000 - 500_000 - 100_000;
    const taxableGain = grossGain - 1_000_000;
    expect(result.steps[0]?.inputs).toEqual({
      saleConsideration: 10_000_000,
      acquisitionCost: 4_000_000,
      improvementCost: 500_000,
      transferExpenses: 100_000,
      exemption: 1_000_000,
      taxableGain,
      rate: 0.125,
    });
  });
});

it('requires a review before taxing only the gain from a portfolio that also has a transfer-cost loss', () => {
  const transaction = {
    saleDate: '2025-01-15',
    purchaseDate: '2021-02-01',
    saleConsideration: 200000,
    acquisitionCost: 100000,
    assetType: 'OTHER' as const,
  };
  const loss = { ...transaction, saleConsideration: 102000, transferExpenses: 12000 };
  expect(() => computeLtcg112({ transactions: [transaction, loss], ay: 'AY2025-26' })).toThrow(
    /CA review/,
  );
});
