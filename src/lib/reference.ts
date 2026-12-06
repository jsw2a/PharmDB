/**
 * Reference text for Orange Book terminology.
 *
 * Therapeutic equivalence (TE) code descriptions are the headings used in the
 * FDA Orange Book Preface, section 1.7 ("Therapeutic Equivalence Evaluations
 * Codes"): https://www.fda.gov/drugs/development-approval-process-drugs/orange-book-preface
 *
 * Patent use code and exclusivity code definitions are NOT kept here: the data
 * pipeline downloads FDA's official lists and publishes them in codes.json.
 */

export const TE_CODE_DESCRIPTIONS: Record<string, string> = {
  AA: 'Products in conventional dosage forms not presenting bioequivalence problems',
  AB: 'Products meeting necessary bioequivalence requirements',
  AN: 'Solutions and powders for aerosolization',
  AO: 'Injectable oil solutions',
  AP: 'Injectable aqueous solutions and, in certain instances, intravenous non-aqueous solutions',
  AT: 'Topical products',
  BC: 'Extended-release dosage forms (capsules, injectables and tablets)',
  BD: 'Active ingredients and dosage forms with documented bioequivalence problems',
  BE: 'Delayed-release oral dosage forms',
  BN: 'Products in aerosol-nebulizer drug delivery systems',
  BP: 'Active ingredients and dosage forms with potential bioequivalence problems',
  BR: 'Suppositories or enemas that deliver drugs for systemic absorption',
  BS: 'Products having drug standard deficiencies',
  BT: 'Topical products with bioequivalence issues',
  BX: 'Drug products for which the data are insufficient to determine therapeutic equivalence',
};

/**
 * Describes a TE code such as "AB2" or "AB1,AB2". Numbered AB codes (AB1, AB2...)
 * distinguish multiple reference drugs that are not equivalent to each other.
 */
export function describeTeCode(code: string): string {
  if (!code) return 'No therapeutic equivalence code assigned';
  const parts = code.split(',').map((c) => c.trim());
  const described = parts.map((c) => {
    const base = c.slice(0, 2);
    const text = TE_CODE_DESCRIPTIONS[base];
    if (!text) return `${c}: see Orange Book Preface`;
    const suffix = c.length > 2 ? ` (${c}: numbered code for one of several reference drugs)` : '';
    return `${c}: ${text}${suffix}`;
  });
  return described.join('; ');
}

export const teCategory = (code: string): 'A' | 'B' | null =>
  code.startsWith('A') ? 'A' : code.startsWith('B') ? 'B' : null;

/** Base exclusivity code: "ODE-412" -> "ODE", "I-912" -> "I", "NCE*" -> "NCE*". */
export const baseExclusivityCode = (code: string) => code.replace(/-\d+$/, '');

export const EXCLUSIVITY_GROUP_LABELS: Record<string, string> = {
  NCE: 'New chemical entity',
  'NCE*': 'New chemical entity (enantiomer)',
  ODE: 'Orphan drug',
  'ODE*': 'Shares ODE-protected use',
  PED: 'Pediatric',
  I: 'New indication',
  M: 'Miscellaneous',
  NPP: 'New patient population',
  NP: 'New product',
  PC: 'Patent challenge (180-day)',
  GAIN: 'GAIN (antibiotics)',
  CGT: 'Competitive generic therapy',
  D: 'New dosing schedule',
  NS: 'New strength',
  NDF: 'New dosage form',
  NC: 'New combination',
  NE: 'New ester or salt',
  NR: 'New route',
  RTO: 'Rx-to-OTC switch or OTC use',
  W: 'Waived',
};

export const GLOSSARY: { term: string; definition: string }[] = [
  {
    term: 'NDA / ANDA',
    definition:
      'A New Drug Application (NDA, type "N") is the application for an innovator drug, including 505(b)(2) applications. An Abbreviated New Drug Application (ANDA, type "A") is a generic application that relies on a reference listed drug.',
  },
  {
    term: 'Product number',
    definition: 'FDA numbers each product within an application. Each strength is a separate product.',
  },
  {
    term: 'Reference Listed Drug (RLD)',
    definition:
      'An approved drug product to which new generic versions are compared to show that they are bioequivalent. FDA identifies RLDs in the Orange Book.',
  },
  {
    term: 'Reference Standard (RS)',
    definition:
      'The drug product selected by FDA that an ANDA applicant must use in conducting any in vivo bioequivalence study required for approval.',
  },
  {
    term: 'Therapeutic equivalence (TE) code',
    definition:
      'A rating of whether FDA considers a multisource prescription product therapeutically equivalent to other pharmaceutically equivalent products. Codes beginning with "A" are considered therapeutically equivalent; codes beginning with "B" are not, at this time.',
  },
  {
    term: 'Drug substance / drug product flag',
    definition:
      'For patents submitted on FDA Form 3542 after August 18, 2003, the NDA holder indicates whether the patent claims the drug substance (active ingredient) and/or the drug product (formulation or composition).',
  },
  {
    term: 'Patent use code',
    definition:
      'A code (e.g. U-141) describing the approved method of use claimed by a listed method-of-use patent. Definitions come from FDA’s published list.',
  },
  {
    term: 'Delist requested',
    definition:
      'The NDA holder has asked FDA to delist the patent, but it remains listed because a first ANDA applicant may retain eligibility for 180-day exclusivity based on a paragraph IV certification to it.',
  },
  {
    term: '*PED',
    definition:
      'A patent number with the suffix *PED marks the additional six-month period of pediatric exclusivity attached to that patent. Its date is the patent expiration plus pediatric exclusivity.',
  },
  {
    term: 'Regulatory exclusivity',
    definition:
      'Marketing exclusivity granted by FDA upon approval when statutory requirements are met (e.g. new chemical entity, orphan drug, new clinical investigation). It is separate from patent protection and can run concurrently with it.',
  },
];

export const FDA_LINKS = {
  dataFiles: 'https://www.fda.gov/drugs/drug-approvals-and-databases/orange-book-data-files',
  orangeBookHome:
    'https://www.fda.gov/drugs/drug-approvals-and-databases/approved-drug-products-therapeutic-equivalence-evaluations-orange-book',
  preface: 'https://www.fda.gov/drugs/development-approval-process-drugs/orange-book-preface',
  patentUseCodes: 'https://www.accessdata.fda.gov/scripts/cder/ob/results_patent.cfm',
  exclusivityCodes: 'https://www.accessdata.fda.gov/scripts/cder/ob/results_exclusivity.cfm',
  faq: 'https://www.fda.gov/drugs/development-approval-process-drugs/frequently-asked-questions-patents-and-exclusivity',
  productPage: (applType: string, applNo: string) =>
    `https://www.accessdata.fda.gov/scripts/cder/ob/results_product.cfm?Appl_Type=${applType}&Appl_No=${applNo}`,
  patentPage: (applType: string, applNo: string, productNo: string) =>
    `https://www.accessdata.fda.gov/scripts/cder/ob/patent_info.cfm?Product_No=${productNo}&Appl_No=${applNo}&Appl_type=${applType}`,
};

export const REPO_URL = 'https://github.com/jsw2a/PharmDB';
