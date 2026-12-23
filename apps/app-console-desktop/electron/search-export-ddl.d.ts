declare module 'virtual:desktop-search-export-ddl' {
  const ddl: Record<'magic' | 'hearthstone' | 'yugioh' | 'pokemon', string>;
  export const magicFtsSql: string;
  export const yugiohFtsSql: string;
  export const pokemonFtsSql: string;
  export default ddl;
}
