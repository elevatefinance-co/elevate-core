import { FINANCE_ACTS_TDS } from '../../src/tds/citations/finance-acts.js';
import { ITA_SECTIONS } from '../../src/tds/citations/ita-sections.js';
import { resolveRate } from '../../src/tds/rates/rate-band-resolver.js';

describe('Section 206C(1H) sale of goods', () => {
  it('should collect Rs 1,000 on Rs 10 lakh of eligible excess receipts on 31 March 2025', () => {
    const result = resolveRate({
      section: 'S206C_1H',
      deductionDate: new Date('2025-03-31'),
      panStatus: 'valid',
      isSpecifiedPerson: false,
    });
    expect((1_000_000 * result.effectiveRateBasisPoints) / 10_000).toBe(1_000);
    expect(result.citations).toContain(ITA_SECTIONS.SEC_206C_1H);
  });

  it.each(['valid', 'not_furnished', 'inoperative'] as const)(
    'should end collection on 1 April 2025 with PAN status %s, including uplift',
    (panStatus) => {
      const result = resolveRate({
        section: 'S206C_1H',
        deductionDate: new Date('2025-04-01'),
        panStatus,
        isSpecifiedPerson: true,
      });
      expect(result).toMatchObject({
        baseRateBasisPoints: 0,
        effectiveRateBasisPoints: 0,
        upliftReason: 'NONE',
        upliftFactor: 1,
        citations: [ITA_SECTIONS.SEC_206C_1H, FINANCE_ACTS_TDS.FA_2025_S206C_1H_SUNSET],
      });
    },
  );
});

describe('withholding and collection with insufficient PAN', () => {
  it.each([
    ['S194B', 3000],
    ['S194O', 500],
    ['S194Q', 500],
    ['S206C_1F', 500],
    ['S206C_1H', 100],
    ['S194F', 0],
  ] as const)('uses the section-specific floor for %s', (section, expected) => {
    expect(
      resolveRate({
        section,
        deductionDate: new Date('2025-03-31'),
        panStatus: 'not_furnished',
        isSpecifiedPerson: false,
      }).effectiveRateBasisPoints,
    ).toBe(expected);
  });
  it('honours a higher verified rate in force on withholding', () => {
    expect(
      resolveRate({
        section: 'S194C_OTHER',
        deductionDate: new Date('2025-04-01'),
        panStatus: 'not_furnished',
        isSpecifiedPerson: false,
        rateInForceBasisPoints: 2800,
      }).effectiveRateBasisPoints,
    ).toBe(2800);
  });
  it('applies the higher collection rate when both historic PAN and non-filer rules apply', () => {
    expect(
      resolveRate({
        section: 'S206C_1H',
        deductionDate: new Date('2025-03-31'),
        panStatus: 'not_furnished',
        isSpecifiedPerson: true,
      }),
    ).toMatchObject({
      effectiveRateBasisPoints: 500,
      upliftReason: 'TCS_SPECIFIED_PERSON_S206CCA',
    });
  });
  it.each(['S194_IA', 'S194_IB', 'S194M', 'S194BA'] as const)(
    'honours the 206AB exemption for %s in FY2024-25',
    (section) => {
      const r = resolveRate({
        section,
        deductionDate: new Date('2025-03-31'),
        panStatus: 'valid',
        isSpecifiedPerson: true,
      });
      expect(r.effectiveRateBasisPoints).toBe(r.baseRateBasisPoints);
    },
  );
});
