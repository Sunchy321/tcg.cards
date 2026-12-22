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

## 2. Card marks (1.1.0)

- Files: `raw/{default,orb,flat}/mark-*.svg`. The outlines for EX, ex, GX,
  TAG TEAM, V, VMAX, VSTAR, V-UNION, BREAK, LEGEND and LV.X adapt
  [EssentiarumTCG v1.00](https://pokemonaaah.net/art/fonts/) by Philippe
  Van Lieu (Nick15), © 2026. Source files in the author's archive were
  EssentiarumTCG v1-COLR.otf and v1-SVG.otf. Changes include scaling,
  spacing, contour assembly, borders and new fills. Inline V-UNION combines
  the text V with a resized, slanted suffix. ACE SPEC was drawn separately
  from the side of Prime Catcher (TEF 157/162), rotated for horizontal reading.
- Print references include Pikachu V-UNION (English SWSH139–142), Mimikyu,
  Rayquaza EX, Pikachu ex, Greninja BREAK, Lugia LEGEND, Lucario LV.X and
  Spiritomb from the local card viewer. Additional references from Pokémon
  TCG API are [Lapras GX](https://images.pokemontcg.io/sm1/35_hires.png),
  [Pikachu & Zekrom GX](https://images.pokemontcg.io/sm9/33_hires.png),
  [Pikachu VMAX](https://images.pokemontcg.io/swsh4/44_hires.png) and
  [Arceus VSTAR](https://images.pokemontcg.io/swsh9/123_hires.png).
- **Local evaluation only.** The [author's terms, §6](https://pokemonaaah.net/about/legal/)
  restrict personal use to non-commercial purposes and require permission
  for redistribution or commercial projects. The download page mentions
  non-commercial Creative Commons terms without specifying a grant for
  these derived fonts. Permission for adaptation, embedding and distribution
  of the outlines and the underlying Pokémon artwork remains unverified.
  No OFL grant is claimed. Do not publish the SVGs or binaries pending clearance.

## 3. Gold Star and Prism Star (1.2.0)

- The six `raw/{default,orb,flat}/mark-{gold,prism}-star.svg` files adapt
  the Star and Prism Star outlines and colors from EssentiarumTCG v1-SVG.otf
  (glyphs 107 and 94, attribution and terms in section 2). Changes include
  scaling, alignment, foreground silhouettes and solid bands for the flat prism.
- Checked against Espeon (POP5 16/17), Charizard (EX Dragon Frontiers 100/101),
  Jirachi (Celestial Storm 97/168) and Darkrai (Japanese SM5S 031/066).
  Giovanni’s Scheme (BREAKthrough 162/162) uses a plain option diamond.
- **Local evaluation only.** The same restrictions as section 2 apply.
  No OFL grant or permission to publish, embed or redistribute is assumed.
