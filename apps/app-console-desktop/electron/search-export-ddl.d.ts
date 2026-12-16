declare module 'virtual:desktop-search-export-ddl' {
  const ddl: Record<'magic' | 'hearthstone' | 'yugioh', string>;
  export const magicFtsSql: string;
  export const yugiohFtsSql: string;
  export default ddl;
}
