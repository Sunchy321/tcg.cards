# Use kebab-case for game statuses

All games use lowercase kebab-case for project-owned announcement statuses, format restrictions, legality values and substatus identifiers. A single spelling such as `game-changer` lets stored values, search expressions, translations and icons share identifiers even though adopting it requires migrating existing records.

Keep numeric encodings such as `score-100` intact. Preserve upstream names such as Scryfall's `game-changer` at import boundaries. Event types, groups, database column names and operational workflow states have separate naming conventions.
