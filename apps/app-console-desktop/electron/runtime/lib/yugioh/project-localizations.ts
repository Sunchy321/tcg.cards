import { and, inArray, isNotNull, sql } from 'drizzle-orm';

import type { Card } from '@tcg-cards/db/schema/local/yugioh';
import { CardLocalization, CnocgCards, NeuronCards } from '@tcg-cards/db/schema/local/yugioh';

import type { YugiohLocalDb } from './yugioh-local-db';

/** Supplies the active card identities and their cached official translations. */
interface Inputs {
  cards:   Pick<typeof Card.$inferSelect, 'id' | 'cid'>[];
  neuron:  Pick<typeof NeuronCards.$inferSelect, 'cid' | 'locale' | 'data'>[];
  chinese: Pick<typeof CnocgCards.$inferSelect, 'cid' | 'data'>[];
}

const supportedNeuronLocales = ['ja', 'en', 'cn'];

/** Matches official text to known identities and keeps the dedicated Chinese source first. */
export function planOfficialLocalizations({ cards, neuron, chinese }: Inputs) {
  const cardIds = new Map(cards.flatMap(card => card.cid == null ? [] : [[card.cid, card.id]] as const));
  const rows = new Map<string, typeof CardLocalization.$inferInsert>();
  const unmatched = new Set<number>();

  for (const { cid, locale, data } of neuron) {
    if (!data || (locale !== 'ja' && locale !== 'en' && locale !== 'cn')) {
      continue;
    }

    const cardId = cardIds.get(cid);
    if (cardId === undefined) {
      unmatched.add(cid);
      continue;
    }

    const language = locale === 'cn' ? 'zhs' : locale;
    rows.set(`${cardId}:${language}`, {
      cardId,
      locale:       language,
      source:       '',
      name:         data.name,
      rubyName:     data.ruby ?? null,
      text:         data.text ?? null,
      pendulumText: data.pendulumText ?? null,
    });
  }

  for (const { cid, data } of chinese) {
    if (!data) {
      continue;
    }

    const cardId = cardIds.get(cid);
    if (cardId === undefined) {
      unmatched.add(cid);
      continue;
    }

    const key = `${cardId}:zhs`;
    const fallback = rows.get(key);
    rows.set(key, {
      cardId,
      locale:       'zhs',
      source:       '',
      name:         data.cardName,
      rubyName:     fallback?.rubyName ?? null,
      text:         data.cardText ?? fallback?.text ?? null,
      pendulumText: data.pendulumText ?? fallback?.pendulumText ?? null,
    });
  }

  return { rows: [...rows.values()], unmatched: unmatched.size };
}

/** Transaction shared with the card writer so a failed run leaves no partial facts. */
export type YugiohProjectionTransaction = Parameters<Parameters<YugiohLocalDb['transaction']>[0]>[0];

/** Matches cached official translations to the active cards in the current transaction. */
export async function loadOfficialLocalizations(
  tx: YugiohProjectionTransaction,
  cards: Inputs['cards'],
  onSourceRead?: (completed: number) => Promise<void>,
) {
  const neuron = await tx.select({ cid: NeuronCards.cid, locale: NeuronCards.locale, data: NeuronCards.data })
    .from(NeuronCards)
    .where(and(inArray(NeuronCards.locale, supportedNeuronLocales), isNotNull(NeuronCards.data)));
  await onSourceRead?.(1);
  const chinese = await tx.select({ cid: CnocgCards.cid, data: CnocgCards.data }).from(CnocgCards).where(isNotNull(CnocgCards.data));
  await onSourceRead?.(2);

  return planOfficialLocalizations({ cards, neuron, chinese });
}

/** Writes changed localizations and keeps existing text when a source omits a field. */
export async function writeLocalizations(
  tx: YugiohProjectionTransaction,
  rows: (typeof CardLocalization.$inferInsert)[],
  signal?: AbortSignal,
  onRowsWritten?: (completed: number) => Promise<void>,
) {
  const now = new Date();
  let written = 0;

  for (let index = 0; index < rows.length; index += 500) {
    signal?.throwIfAborted();
    const chunk = rows.slice(index, index + 500);
    const changes = await tx.insert(CardLocalization)
      .values(chunk)
      .onConflictDoUpdate({
        target: [CardLocalization.cardId, CardLocalization.locale, CardLocalization.source],
        set:    {
          name:         sql`excluded.name`,
          rubyName:     sql`coalesce(excluded.ruby_name, ${CardLocalization.rubyName})`,
          typeline:     sql`coalesce(excluded.typeline, ${CardLocalization.typeline})`,
          text:         sql`coalesce(excluded.text, ${CardLocalization.text})`,
          pendulumText: sql`coalesce(excluded.pendulum_text, ${CardLocalization.pendulumText})`,
          deletedAt:    null,
          updatedAt:    now,
        },
        setWhere: sql`(${CardLocalization.name}, ${CardLocalization.rubyName}, ${CardLocalization.typeline}, ${CardLocalization.text}, ${CardLocalization.pendulumText})
            is distinct from (excluded.name, coalesce(excluded.ruby_name, ${CardLocalization.rubyName}), coalesce(excluded.typeline, ${CardLocalization.typeline}), coalesce(excluded.text, ${CardLocalization.text}), coalesce(excluded.pendulum_text, ${CardLocalization.pendulumText}))
          or ${CardLocalization.deletedAt} is not null`,
      })
      .returning({ cardId: CardLocalization.cardId });
    written += changes.length;
    await onRowsWritten?.(index + chunk.length);
  }

  signal?.throwIfAborted();
  return written;
}
