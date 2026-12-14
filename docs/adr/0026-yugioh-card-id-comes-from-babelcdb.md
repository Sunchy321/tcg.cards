# A Yu-Gi-Oh! card ID comes from the released BabelCDB main record

Superseded by [ADR 0028](0028-yugioh-ordinary-card-codes-come-from-ygopro.md).

A released BabelCDB main record supplies the canonical decimal card code. The local projector stores the code as text to preserve leading zeroes and simulator codes, including nine-digit Skill codes. The official Konami CID links source records to that identity. An alias requires matching CID evidence before joining the main record. A reviewed source correction may change the candidate code while preserving the original dataset and row key. A conflicting CID or established source mapping is held for review.

**Why**

Local auto-increment IDs depend on the order in which records are imported. Konami CIDs represent official card identity across sources but are unavailable for some of the released records in scope. Using the released BabelCDB main record gives the local and remote datasets a common ID that can be derived again from the same snapshot. Printed passwords remain separate card facts. The publisher copies the projected ID unchanged.
