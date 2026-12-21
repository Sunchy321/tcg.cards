# LICENSES — Pokémon TCG

This file records the asset sources and license basis for `fonts/pokemon/`.

## 1. Base energy symbol SVGs

- Location: `fonts/pokemon/raw/{default,orb,flat}/` (11 symbols per style).
- Sources and basis:
  - The orb SVGs reconstruct the colors, shading, and highlights of the bitmap
    artwork on [page 4 of the official XY rulebook](https://assets.pokemon.com/assets/cms2/pdf/trading-card-game/rulebook/xy1-rulebook-en.pdf#page=4).
    Their symbol outlines are fitted from the Scarlet & Violet vector paths
    listed below. The extracted XY PNG references are stored in
    `design/assets/xy_rulebook_png/`.
  - The flat SVGs come from the vector artwork next to the Energy Types
    headings on [page 4 of the official Scarlet & Violet rulebook](https://assets.pokemon.com/assets/cms2/pdf/trading-card-game/rulebook/par_rulebook_en.pdf#page=4).
    The SVGs preserve the original paths and use sRGB fills. The default style
    uses the same symbol paths and placement with `currentColor`.
- License: The Pokémon energy artwork is © Nintendo / Creatures / GAME FREAK /
  The Pokémon Company (and related IP owners). It has not been verified whether these
  sources permit converting the graphics into glyphs, distributing them with
  the font binary, installing/embedding/redistributing, or re-licensing.
  Until that per-asset audit is completed, this font is **not** declared as
  OFL and no redistribution rights for these assets are assumed.
