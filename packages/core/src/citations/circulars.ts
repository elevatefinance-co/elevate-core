/* CBDT Circulars, Notifications and Press-Releases referenced by the rule modules. Kept in a single const so
 * that a consumer renders "Clarified by CBDT Circular X/YYYY" next to the affected number and links to the
 * official PDF on incometaxindia.gov.in.
 *
 * New circulars get appended. Never re-shuffle, because existing consumers cache the keys. */

import type { CircularCitation } from '../types/citation.js';

export const circularCitation = (
  number: string,
  date: string,
  note?: string,
  url?: string,
): CircularCitation => ({
  kind: 'circular',
  number,
  date,
  ...(note !== undefined ? { note } : {}),
  ...(url !== undefined ? { url } : {}),
});

export const CIRCULARS = {
  CBDT_CIRC_12_2024: circularCitation(
    '12/2024',
    '2024-10-15',
    'Guidance Note 1/2024 on the Direct Tax Vivad se Vishwas Scheme, 2024.',
    'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2065115',
  ),
  CBDT_CIRC_1_2023: circularCitation(
    '1/2023',
    '2023-04-01',
    'Specified mutual-fund / debt MF. Section 50AA introduction; gains always slab-rate after 01-Apr-2023 regardless of holding period.',
  ),
  CBDT_CIRC_13_2022: circularCitation(
    '13/2022',
    '2022-06-22',
    'Valuation of specified security / sweat equity (RSU / ESOP) perquisite. Clarifications on FMV sourcing for foreign-listed shares and exercise-date determination.',
  ),
} as const;

export type CircularKey = keyof typeof CIRCULARS;
