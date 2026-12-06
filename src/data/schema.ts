/**
 * Data model for PharmDB.
 *
 * These types mirror the three files in the FDA Orange Book data download
 * (products.txt, patent.txt, exclusivity.txt). Field meanings follow FDA's
 * "Orange Book Data Files" data descriptions. Nothing here is inferred or
 * enriched: values are parsed and normalized (dates to ISO 8601, Y/blank
 * flags to booleans) but otherwise kept exactly as FDA publishes them.
 */

export const SCHEMA_VERSION = 1;

/** "N" = NDA (innovator, including 505(b)(2)); "A" = ANDA (generic). */
export type ApplType = 'N' | 'A';

/** Orange Book "Type" column: prescription, over-the-counter, or discontinued. */
export type MarketStatus = 'RX' | 'OTC' | 'DISCN';

export interface Product {
  /** Active ingredient(s); multiple ingredients are separated by "; ". */
  ingredient: string;
  dosageForm: string;
  route: string;
  tradeName: string;
  /** Applicant short name (FDA condenses this to at most 20 characters). */
  applicant: string;
  strength: string;
  applType: ApplType;
  /** Six-digit application number, e.g. "021366". */
  applNo: string;
  /** Three-digit product number, e.g. "001". Each strength is a product. */
  productNo: string;
  /** Therapeutic equivalence code(s); empty when none assigned. */
  teCode: string;
  /** ISO date, or null when FDA lists "Approved Prior to Jan 1, 1982". */
  approvalDate: string | null;
  /** Reference Listed Drug. */
  rld: boolean;
  /** Reference Standard. */
  rs: boolean;
  status: MarketStatus;
  applicantFullName: string;
}

export interface PatentRecord {
  applType: ApplType;
  applNo: string;
  productNo: string;
  /**
   * Patent number exactly as listed. Rows whose number ends in "*PED"
   * represent pediatric exclusivity attached to that patent.
   */
  patentNo: string;
  /** ISO date the patent expires, as submitted, including extensions. */
  expireDate: string;
  drugSubstance: boolean;
  drugProduct: boolean;
  /** Patent use code (e.g. "U-141"); empty when not a method-of-use listing. */
  useCode: string;
  /** Sponsor requested delisting; patent remains listed (see FDA notes). */
  delistRequested: boolean;
  /** ISO date FDA received the patent information; null if not recorded. */
  submissionDate: string | null;
}

export interface ExclusivityRecord {
  applType: ApplType;
  applNo: string;
  productNo: string;
  /** Exclusivity code, e.g. "NCE", "ODE-412", "PED", "I-912". */
  code: string;
  /** ISO date the exclusivity expires. */
  expireDate: string;
}

export interface Dataset {
  products: Product[];
  patents: PatentRecord[];
  exclusivities: ExclusivityRecord[];
}

export interface CodeDefinitions {
  /** Patent use code -> FDA definition. Only codes referenced in the data. */
  patentUseCodes: Record<string, string>;
  /** Exclusivity code -> FDA definition. Base codes plus referenced codes. */
  exclusivityCodes: Record<string, string>;
}

export interface DatasetMeta {
  schemaVersion: number;
  source: {
    /** Landing page that documents the files. */
    pageUrl: string;
    /** Direct download URL for the ZIP. */
    downloadUrl: string;
    /** File name FDA supplied (Content-Disposition), e.g. EOBZIP_2026_10.zip. */
    fileName: string | null;
    /** HTTP Last-Modified of the ZIP as served by FDA (ISO), when available. */
    lastModified: string | null;
    sha256: string;
    bytes: number;
    /** When PharmDB downloaded the file (ISO). */
    retrievedAt: string;
  };
  codeDefinitions: {
    patentUseCodesUrl: string;
    exclusivityCodesUrl: string;
    retrievedAt: string | null;
  };
  /** When this dataset was successfully processed and validated (ISO). */
  processedAt: string;
  counts: {
    products: number;
    applications: number;
    ndaApplications: number;
    andaApplications: number;
    patentRows: number;
    distinctPatents: number;
    exclusivityRows: number;
    ingredients: number;
  };
  /** Latest approval date present in products.txt (ISO). */
  latestApprovalDate: string | null;
  /** Latest patent submission date present in patent.txt (ISO). */
  latestPatentSubmissionDate: string | null;
}
