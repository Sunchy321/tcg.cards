# /// script
# dependencies = ["fonttools==4.64.0", "brotli==1.2.0", "uharfbuzz==0.56.1"]
# ///
"""Build with uv run scripts/build-unown.py /path/to/UnownTCG.ttf from site-pokemon."""

from hashlib import sha256
from io import BytesIO
from pathlib import Path
from string import ascii_uppercase
import sys

import uharfbuzz as hb
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

# Philippe Van Lieu's Unown TCG 1.006 from https://pokemonaaah.net/fonts/unownTCG/UnownTCG.rar
SOURCE_SHA256 = "c1c34db31f748ba812aa63e2cd9e8024a907b577a4715dc777983d436d9053ec"
OUTPUT = Path(__file__).resolve().parents[1] / "public" / "UnownTCG-Brackets-1.006.woff2"
LETTERS = ascii_uppercase + "!?"


def add_bracket(font, char, name):
    """Supply real bracket glyphs so the entire token shapes in one font run."""
    pen = TTGlyphPen(None)
    points = [(230, 830), (230, 770), (100, 770), (100, -70),
              (230, -70), (230, -130), (35, -130), (35, 830)]
    if char == "]":
        points = [(265 - x, y) for x, y in reversed(points)]
    pen.moveTo(points[0])
    for point in points[1:]:
        pen.lineTo(point)
    pen.closePath()
    font["glyf"][name] = pen.glyph()
    font["hmtx"][name] = (265, 35)
    for table in font["cmap"].tables:
        if table.isUnicode():
            table.cmap[ord(char)] = name


def verify(data):
    """Shape the packaged font and compare each ligature with the source letter."""
    font = TTFont(BytesIO(data))
    font.flavor = None
    sfnt = BytesIO()
    font.save(sfnt)
    face = hb.Font(hb.Face(sfnt.getvalue()))
    for char in LETTERS:
        buf = hb.Buffer()
        buf.add_str(f"[{char}]")
        buf.guess_segment_properties()
        hb.shape(face, buf)
        if [g.codepoint for g in buf.glyph_infos] != [font.getGlyphID(font.getBestCmap()[ord(char)])]:
            raise ValueError(f"Invalid ligature for [{char}]")


def build(source):
    """Preserve the original outlines and add default ligatures in a renamed webfont."""
    data = source.read_bytes()
    if sha256(data).hexdigest() != SOURCE_SHA256:
        raise ValueError("Expected UnownTCG.ttf version 1.006 from the original archive")
    font = TTFont(BytesIO(data), recalcTimestamp=False)
    del font["DSIG"]
    names = {1: "Unown TCG Brackets", 3: "UnownTCG-Brackets-1.006",
             4: "Unown TCG Brackets Regular", 6: "UnownTCG-Brackets"}
    for record in font["name"].names:
        if record.nameID in names:
            record.string = names[record.nameID].encode(record.getEncoding())
    add_bracket(font, "[", "bracketleft")
    add_bracket(font, "]", "bracketright")
    cmap = font.getBestCmap()
    rules = [f"sub bracketleft {cmap[ord(c)]} bracketright by {cmap[ord(c)]};" for c in LETTERS]
    addOpenTypeFeaturesFromString(font, "feature liga {\n" + "\n".join(rules) + "\n} liga;")
    font.flavor = "woff2"
    output = BytesIO()
    font.save(output)
    verify(output.getvalue())
    OUTPUT.write_bytes(output.getvalue())


if __name__ == "__main__":
    build(Path(sys.argv[1]))
