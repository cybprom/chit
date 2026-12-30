# Draws the three writeup diagrams as SVG beside this file: python3 docs/writeup/make-diagrams.py
# The PNGs beside them are these SVGs rendered in Chromium at 1920 px wide.
# Colours and faces are the app's tokens (apps/web/src/styles/theme.css): page, surface, ink,
# ink-secondary, line, inactive and person-1..3. No terracotta or dark card: in the app they
# mean your next money move and what is contested or could be lost (DESIGN §4).
from pathlib import Path
HERE = Path(__file__).parent
PAGE, SURFACE, INK, INK2, LINE, INACTIVE = '#E8ECE3', '#FFFFFF', '#1D2920', '#4F5C54', '#E3E7DF', '#D9DFD3'
PERSON = {'Maya': '#E4E0D8', 'Theo': '#F3DE9A', 'Sam': '#F6C3A6', 'Aleks': '#E4E0D8'}
WORDS = "'Bricolage Grotesque', 'Helvetica Neue', Helvetica, Arial, sans-serif"
FIG = "'Roboto Flex', 'Helvetica Neue', Helvetica, Arial, sans-serif"

def svg(w, h, body, title):
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" role="img">
<title>{title}</title>
<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="{INK2}"/></marker></defs>
<rect width="{w}" height="{h}" fill="{PAGE}"/>
{body}
</svg>
'''
def text(x, y, s, size=15, fill=INK, weight=400, anchor='start', face=WORDS):
    return f'<text x="{x}" y="{y}" font-family="{face}" font-size="{size}" font-weight="{weight}" fill="{fill}" text-anchor="{anchor}">{s}</text>'
def dot(x, y, who, label=None, filled=True, r=9):
    fill = PERSON[who] if filled else SURFACE
    s = f'<circle cx="{x}" cy="{y}" r="{r}" fill="{fill}" stroke="{INK}" stroke-width="1.5"/>'
    return s + (text(x, y - 18, label, 13, INK2, anchor='middle', face=FIG) if label else '')
def arrow(x1, y1, x2, y2, dash=False):
    d = ' stroke-dasharray="5 4"' if dash else ''
    return f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{INK2}" stroke-width="1.5" marker-end="url(#a)"{d}/>'
def lane(y, who, x0=110, x1=700):
    return f'<line x1="{x0}" y1="{y}" x2="{x1}" y2="{y}" stroke="{INACTIVE}" stroke-width="2"/>' + text(x0 - 16, y + 5, who, 15, INK, 600, 'end')
def card(x, y, w, h):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="20" fill="{SURFACE}"/>'

# 1. The same two writes, ordered by a clock and as they happened.
b = card(24, 24, 712, 196) + text(48, 60, 'As a hybrid logical clock sees them', 17, INK, 600)
b += f'<line x1="72" y1="140" x2="700" y2="140" stroke="{INACTIVE}" stroke-width="2"/>'
b += text(72, 132, 'timestamp order →', 13, INK2)
b += dot(300, 140, 'Theo') + text(300, 112, 'Theo edits: 150.00', 14, INK, anchor='middle') + text(300, 172, '14:02', 13, INK2, anchor='middle', face=FIG)
b += dot(560, 140, 'Sam') + text(560, 112, 'Sam deletes', 14, INK, anchor='middle') + text(560, 172, '14:06 (his clock, 5 min fast)', 13, INK2, anchor='middle', face=FIG)
b += arrow(318, 140, 540, 140) + text(430, 132, 'later wins', 13, INK2, anchor='middle')
b += text(48, 204, 'The delete is “later”, so Theo’s 150.00 is gone. Fix Sam’s clock and the edit wins instead.', 14, INK2)
b += card(24, 244, 712, 236) + text(48, 280, 'As it happened', 17, INK, 600)
b += lane(330, 'Theo', 150) + lane(420, 'Sam', 150) + lane(375, 'Maya', 150)
b += dot(200, 375, 'Maya') + text(200, 405, 'boat 120.00', 13, INK2, anchor='middle', face=FIG)
b += arrow(208, 369, 290, 336) + arrow(208, 381, 290, 414)
b += dot(380, 330, 'Theo', 'edit') + dot(380, 420, 'Sam', 'delete')
b += text(440, 380, 'no arrow either way:', 14, INK2) + text(440, 398, 'neither had seen the other', 14, INK2)
b += text(48, 464, 'Version vectors say these are concurrent, whatever the clocks. chit keeps both and asks.', 14, INK2)
open(HERE / 'diagram-1-clocks.svg', 'w').write(svg(760, 504, b, 'The same two writes as a hybrid logical clock orders them, where the later one wins, and as they happened, where neither had seen the other.'))

# 2. Three phones; one record's vector, and what it covers.
b = card(24, 24, 792, 372)
b += f'<rect x="96" y="52" width="480" height="160" rx="16" fill="{LINE}"/>'
b += lane(90, 'Maya', x1=780) + lane(180, 'Theo', x1=780) + lane(270, 'Sam', x1=780)
b += dot(150, 90, 'Maya', 'M1') + dot(330, 90, 'Maya', 'M2') + dot(520, 90, 'Maya', 'M3', r=11)
b += dot(260, 180, 'Theo', 'T1')
b += dot(300, 270, 'Sam', 'S1', filled=False) + dot(470, 270, 'Sam', 'S2', filled=False)
b += arrow(158, 98, 214, 172) + arrow(268, 172, 314, 100)
b += text(600, 84, 'M3 carries', 14, INK2) + text(600, 104, '{ Maya 3, Theo 1, Sam 0 }', 14, INK, 600, face=FIG)
b += text(48, 330, 'The shaded records are in M3’s causal past: Maya had seen them when she wrote it.', 14, INK2)
b += text(48, 352, 'S1 and S2 are not, and M3 is not in theirs: they are concurrent with it.', 14, INK2)
b += text(48, 374, 'This is the only comparison the merge makes. No clock is read.', 14, INK2)
open(HERE / 'diagram-2-vectors.svg', 'w').write(svg(840, 420, b, 'Three phones; one record carries the vector Maya 3, Theo 1, Sam 0, and the records it covers are shaded.'))

# 3. The settlement: inside is what the payment had seen, whatever the dates say.
b = card(24, 24, 712, 352)
b += f'<rect x="96" y="52" width="372" height="160" rx="16" fill="{LINE}"/>'
b += lane(100, 'Aleks') + lane(180, 'Theo')
b += dot(150, 100, 'Aleks') + text(116, 72, 'Taxi to Alfama, Sat 7 Mar', 14, INK)
b += arrow(158, 108, 252, 172)
b += dot(270, 180, 'Theo') + text(270, 208, 'Theo: “I sent 18.00”', 14, INK, anchor='middle')
b += dot(560, 180, 'Theo') + text(560, 208, 'Taxi home, Fri 6 Mar', 14, INK, anchor='middle') + text(560, 228, 'written offline', 13, INK2, anchor='middle')
b += arrow(278, 172, 392, 108)
b += dot(410, 100, 'Aleks') + text(410, 72, 'Aleks: “it arrived”', 14, INK, anchor='middle')
b += arrow(576, 176, 660, 112, dash=True) + text(668, 136, 'syncs', 13, INK2) + text(668, 152, 'later', 13, INK2)
b += text(48, 262, 'Shaded: what the payment had seen. That is the settlement, and it is read from vectors.', 14, INK2)
b += text(48, 284, 'Taxi home is dated a day before Taxi to Alfama, and is still outside: Theo wrote it after', 14, INK2)
b += text(48, 306, 'saying he paid. History shows it above the line, saying why. Balances never needed this:', 14, INK2)
b += text(48, 328, 'the payment counts as 18.00 either way, and the taxi starts the next round.', 14, INK2)
open(HERE / 'diagram-3-settlement.svg', 'w').write(svg(760, 400, b, 'A settlement read from vectors: what the payment had seen is inside; an expense dated earlier but written later is outside.'))
