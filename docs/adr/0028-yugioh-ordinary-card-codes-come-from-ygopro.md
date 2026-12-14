# YGOPRO supplies ordinary Yu-Gi-Oh! card codes and BabelCDB supplies Skills

This supersedes [ADR 0026](0026-yugioh-card-id-comes-from-babelcdb.md). Ordinary cards use released YGOPRO codes, combat facts and set codes. Skills retain BabelCDB codes. Existing IDs and references survive a source change. Source mappings include the provider because different simulators can assign the same code to unrelated cards.

A matching CID supports merging alternate artwork. A reviewed card with its own CID can share a rules name with another card and still require a separate ID. For example, Normal Black Luster Soldier has code `05405695` and CID 19092 but no printed password. Other unverified aliases remain pending.

Regional print availability belongs to individual printings. Simulator card pool flags vary by language even in the same release. Keep historical values intact and defer availability reconciliation to the print model.

**Why**

YGOPRO covers more released cards and aligns with YGOCDB on simulator codes that collide in BabelCDB. BabelCDB covers Skills absent from YGOPRO. Replacing every old code with a new provider's code would risk breaking references and incorrectly linking cards with different CIDs.
