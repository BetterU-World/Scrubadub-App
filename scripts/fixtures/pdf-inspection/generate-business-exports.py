"""Regenerate fictional ReportLab exports; never accepts customer documents.

Requires reportlab==4.4.9. The Abel font is bundled under its SIL OFL license.
These are ReportLab exports, NOT Word/Canva/Google Docs/Acrobat exports.
"""
from pathlib import Path
import hashlib, json
import reportlab
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

root = Path(__file__).resolve().parent
assert reportlab.Version == '4.4.9', 'Use the pinned fixture generator version'
font = root / 'fonts' / 'Abel-Regular.ttf'
pdfmetrics.registerFont(TTFont('FixtureAbel', str(font)))
destination = root / 'exports'
destination.mkdir(exist_ok=True)
for filename, title in [('welcome-packet.pdf', 'Fictional Juniper Cleaning Welcome'), ('pricing-guide.pdf', 'Fictional Juniper Cleaning Pricing')]:
    c = canvas.Canvas(str(destination / filename), pagesize=(612, 792), invariant=1, pageCompression=1)
    c.setTitle(title)
    c.setAuthor('SCRUB fictional fixture generator')
    c.setFont('FixtureAbel', 24)
    c.drawString(50, 720, title)
    c.setFont('FixtureAbel', 14)
    c.drawString(50, 680, 'Fictional content only. Not a customer document.')
    c.drawString(50, 645, 'Welcome. Our fictional business offers careful, friendly service.')
    for y, label, uri in [(600, 'View our fictional guide', 'https://example.test/guide'), (560, 'Email the fictional team', 'mailto:hello@example.test'), (520, 'Call the fictional team', 'tel:+14075550100')]:
        c.drawString(50, y, label)
        c.linkURL(uri, (50, y-4, 300, y+18), relative=0)
    c.bookmarkPage('welcome')
    c.addOutlineEntry('Welcome', 'welcome', level=0)
    c.linkRect('', 'details', (50, 450, 300, 480), relative=0)
    c.drawString(50, 460, 'Continue to fictional service details')
    c.showPage()
    c.bookmarkPage('details')
    c.addOutlineEntry('Service details', 'details', level=0)
    c.setFont('FixtureAbel', 22)
    c.drawString(50, 720, 'Fictional service details')
    c.setFont('FixtureAbel', 14)
    c.drawString(50, 680, 'A downloadable static guide with an embedded subset font.')
    c.drawString(50, 640, 'Blank space below can be completed after printing.')
    c.line(50, 580, 500, 580)
    c.line(50, 520, 500, 520)
    c.save()
manifest = {'generator': 'ReportLab ' + reportlab.Version, 'fontSource': 'https://github.com/google/fonts/tree/main/ofl/abel',
            'vendorExports': False, 'fontSha256': hashlib.sha256(font.read_bytes()).hexdigest(),
            'files': {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(destination.glob('*.pdf'))}}
(destination / 'provenance.json').write_text(json.dumps(manifest, indent=2) + '\n')
print(json.dumps(manifest))
