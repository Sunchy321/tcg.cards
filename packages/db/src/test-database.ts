/** Minimal database surface needed to verify the connected test database name. */
export type DisposableTestDatabaseGuard = {
  $client: {
    unsafe: (query: string) => PromiseLike<unknown>;
  };
};

/**
 * Requires the connected PostgreSQL database name to end with `_test`.
 * Destructive test fixtures call this before clearing tables so a URL that
 * accidentally points at the local development database fails first.
 */
export async function assertDisposableTestDatabase(
  database: DisposableTestDatabaseGuard,
): Promise<string> {
  const result = await database.$client.unsafe('SELECT current_database() AS name');
  const rows = Array.isArray(result) ? result : [];
  const first = rows[0] as { name?: unknown } | undefined;
  const name = typeof first?.name === 'string' ? first.name : '';

  if (!name.endsWith('_test')) {
    throw new Error(
      `Refusing destructive test fixtures on database "${name || '<unknown>'}": `
      + 'test database names must end with "_test". '
      + 'Create a disposable database such as tcg_cards_test and point the *_TEST_DATABASE_URL variables at it.',
    );
  }

  return name;
}
