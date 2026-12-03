export type NameRubyKind = 'name' | 'flavor_name';
export type NameRubyStatus = 'draft' | 'reviewed';

/** One parsed run; `ruby` is present only on annotated runs. */
export interface NameRubySegment {
  text:  string;
  ruby?: string;
}

/** One reviewed mapping row of the ruby authority, projected for lookup. */
export interface NameRubyEntry {
  rubyName:   string;
  /** Per-print overrides keyed `set:number` — same name, different printed reading. */
  exceptions: Record<string, string> | null;
}

/** Reviewed rows of the ruby authority keyed by {@link nameRubyKey}. */
export type NameRubyLookup = Map<string, NameRubyEntry>;

export interface NameRubyQuery {
  lang:    string;
  kind:    NameRubyKind;
  name:    string;
  set?:    string | null;
  number?: string | null;
}
