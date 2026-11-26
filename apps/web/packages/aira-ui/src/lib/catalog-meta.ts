import type { ReactNode } from "react";

export type CatalogCategory = "tokens" | "components" | "patterns";

export type MetaProp = {
  name: string;
  type: string;
  default?: string;
  description?: string;
};

export type MetaExample = {
  tab: string;
  code: string;
};

export type CatalogMeta = {
  /** Human label shown in sidebar and component page header. */
  name: string;
  /** Category — derived from folder location, override only if needed. */
  category?: CatalogCategory;
  tags?: readonly string[];
  description: string;
  /** Truthy when the component wraps a Radix primitive. May be the
      package name (e.g. "@radix-ui/react-tabs") or just true. */
  radix?: boolean | string;
  /** Pattern marker for components composed of multiple primitives. */
  pattern?: string;
  /** Public exports the consumer imports — drives the import line snippet. */
  exports?: readonly string[];
  props?: readonly MetaProp[];
  examples?: readonly MetaExample[];
  cssClasses?: readonly string[];
  accessibility?: readonly string[];
  dos?: readonly string[];
  donts?: readonly string[];
  /** Flagged when canonical examples are still missing — surfaces a chip in the catalog. */
  incomplete?: boolean;
};

export type CatalogPreview = (args: { size?: string; mode?: string }) => ReactNode;
