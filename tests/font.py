# Creates a width reference font for invisible text (PDF text rendering mode 3).
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from io import BytesIO
from base64 import b64encode
fb=FontBuilder(1000,isTTF=True)
fb.font.recalcTimestamp=False
fb.font['head'].created=fb.font['head'].modified=3800000000
fb.setupGlyphOrder(['.notdef','cell'])
fb.setupCharacterMap({33:'cell'})
pen=TTGlyphPen(None)
pen.moveTo((0,-195));pen.lineTo((0,790));pen.lineTo((995,790));pen.lineTo((995,-195));pen.closePath()
fb.setupGlyf({'.notdef':TTGlyphPen(None).glyph(),'cell':pen.glyph()})
fb.setupHorizontalMetrics({name:(1000,0) for name in ['.notdef','cell']})
fb.setupHorizontalHeader(ascent=800,descent=-200)
fb.setupNameTable({'familyName':'SearchLayer','styleName':'Regular','psName':'SearchLayer','fullName':'SearchLayer'})
fb.setupOS2(sTypoAscender=800, sTypoDescender=-200,usWinAscent=800,usWinDescent=200)
fb.setupPost()
fb.setupMaxp()
b=BytesIO()
fb.save(b)
open('src/font.js','w').write('export default "'+b64encode(b.getvalue()).decode()+'";\n')
