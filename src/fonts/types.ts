// 2.4 B — font library types.

export interface CatalogFile {
  url: string;
  /** CSS unicode-range of the subset. */
  range: string;
}

export interface CatalogFace {
  /** "400" or a range "100 900" (variable font). */
  weight: string;
  style: 'normal' | 'italic';
  files: CatalogFile[];
}

export interface CatalogFamily {
  family: string;
  /** Group in the font picker. */
  group: string;
  variable: boolean;
  license: string;
  /** npm package@version (docs/third-party.md). */
  pkg: string;
  faces: CatalogFace[];
}
