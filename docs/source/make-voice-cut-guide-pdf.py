"""Makes docs/MovieCap-Voice-And-Cut-Guide.pdf (needs: pip install reportlab).

Run: python docs/source/make-voice-cut-guide-pdf.py docs/MovieCap-Voice-And-Cut-Guide.pdf
The example times come from planVoice / planCutVoice (src/services/timeline):
check them again when those rules change.
"""
import sys

from reportlab.graphics.shapes import Drawing, Line, Rect, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

OUT = sys.argv[1]
WIDTH = A4[0] - 36 * mm

ss = getSampleStyleSheet()
PURPLE = colors.HexColor("#6D28D9")
GREY = colors.HexColor("#4B5563")
LIGHT = colors.HexColor("#F3F0FF")
VIDEO = colors.HexColor("#93C5FD")
SLOW = colors.HexColor("#FCD34D")
FREEZE = colors.HexColor("#C4B5FD")
VOICE = colors.HexColor("#34D399")
INK = colors.HexColor("#111827")

title = ParagraphStyle("t", parent=ss["Title"], textColor=PURPLE, fontSize=23, leading=28, alignment=0, spaceAfter=4)
sub = ParagraphStyle("s", parent=ss["Normal"], textColor=GREY, fontSize=11, leading=15, spaceAfter=8)
h1 = ParagraphStyle("h1", parent=ss["Heading1"], textColor=PURPLE, fontSize=16, leading=20, spaceBefore=12, spaceAfter=5)
h2 = ParagraphStyle("h2", parent=ss["Heading2"], fontSize=12.5, leading=16, spaceBefore=8, spaceAfter=2)
body = ParagraphStyle("b", parent=ss["Normal"], fontSize=10.5, leading=15, spaceAfter=5)
bullet = ParagraphStyle("bu", parent=body, leftIndent=16, bulletIndent=4, spaceAfter=3)
cell = ParagraphStyle("c", parent=body, fontSize=9.8, leading=13.5, spaceAfter=0)
head = ParagraphStyle("ch", parent=cell, textColor=colors.white, fontName="Helvetica-Bold")
note = ParagraphStyle("n", parent=body, backColor=LIGHT, borderPadding=6, spaceBefore=8, spaceAfter=10)


def P(text, style=body):
    return Paragraph(text, style)


def bullets(items):
    return [Paragraph(t, bullet, bulletText="•") for t in items]


def steps(items):
    return [Paragraph(t, bullet, bulletText=f"{i}.") for i, t in enumerate(items, 1)]


def table(rows, widths):
    data = [[P(c, head) for c in rows[0]]] + [[P(c, cell) for c in r] for r in rows[1:]]
    t = Table(data, colWidths=[WIDTH * w for w in widths], repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), PURPLE),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#FAFAFA")]),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#D1D5DB")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    return t


# ---------- Timeline drawings: 1 second = the same width everywhere ----------
SECOND = WIDTH / 12.6


def bar(d, x0, y, pieces, height=17):
    """pieces: (from, to, colour, text) in seconds of the finished video."""
    for a, b, colour, text in pieces:
        d.add(Rect(x0 + a * SECOND, y, (b - a) * SECOND, height, fillColor=colour, strokeColor=colors.white, strokeWidth=1.2))
        if text:
            d.add(String(x0 + (a + b) / 2 * SECOND, y + height / 2 - 3, text, fontSize=8, fillColor=INK, textAnchor="middle"))


def timeline(video, voice, total):
    d = Drawing(WIDTH, 56)
    bar(d, 0, 35, video)
    bar(d, 0, 18, voice, 13)
    d.add(Line(0, 14, 12 * SECOND, 14, strokeColor=GREY, strokeWidth=0.5))
    for s in range(0, 13, 2):
        d.add(Line(s * SECOND, 14, s * SECOND, 11, strokeColor=GREY, strokeWidth=0.5))
        d.add(String(s * SECOND, 2, f"{s} s", fontSize=7, fillColor=GREY, textAnchor="start" if s == 0 else "middle"))
    if total < 11:
        d.add(String((total + 0.15) * SECOND, 40, "end", fontSize=8, fillColor=GREY))
    return d


def legend():
    d = Drawing(WIDTH, 16)
    x = 0
    for colour, text in ((VIDEO, "normal video"), (SLOW, "slowed video"), (FREEZE, "freeze, zooms in"), (VOICE, "Burmese voice")):
        d.add(Rect(x, 3, 10, 10, fillColor=colour, strokeColor=None))
        d.add(String(x + 14, 5, text, fontSize=9, fillColor=INK))
        x += 116
    return d


def mode(name, text, video, voice, total):
    return KeepTogether([P(name, h2), P(text), timeline(video, voice, total)])


story = [
    P("Voice, cuts and effects", title),
    P("How Suggest story, Cut to voice and Default Edit work in MovieCap. December 2026.", sub),
    P("<b>In short:</b> AI Dub makes the Burmese words and voice. <b>Cut to voice</b> decides which video "
      "stays. <b>Default Edit</b> adds transitions and zooms. Cut to voice and Default Edit are both off "
      "until you choose them, and you can use them together.", note),

    P("1. AI Dub: choose the kind of words", h1),
    table([
        ["Choice", "What you get", "Good for"],
        ["<b>Translate dialogue</b>", "What the people say, in Burmese.", "Films and clips where the talking matters."],
        ["<b>Suggest story</b>", "Gemini watches the video and tells it as a story, like a recap channel. "
         "It is told to leave out channel names and logos.", "Recap videos, and videos with little talking."],
    ], [0.24, 0.46, 0.30]),
    Spacer(1, 6),
    P("<b>Tone</b> (only for Suggest story) is the feeling of the story. You can leave it empty. Type it in English; "
      "the story is still in Burmese. Examples: <i>dramatic suspense</i>, <i>funny</i>, <i>sad and emotional</i>, "
      "<i>scary</i>. It changes the words, not which voice speaks."),
    P("<b>Commentary</b> lines stop the picture for a few seconds while the voice adds a short comment. "
      "They do this with every Cut to voice choice, also with Off."),

    P("2. Cut to voice: which video stays", h1),
    P("The same example for all four choices. The video is 12 seconds long and has two lines:"),
    *bullets([
        "<b>Line 1</b> belongs to seconds 0 to 5. Its voice is 4 seconds long.",
        "<b>Line 2</b> starts at second 10. Its voice is 1.5 seconds long.",
        "Nobody speaks from second 5 to second 10.",
    ]),
    legend(),
    mode("Off (when you choose nothing): 12 seconds",
         "Nothing is cut. After line 1 there are 6 seconds without a voice.",
         [(0, 10, VIDEO, "scene 1, all of it"), (10, 12, VIDEO, "scene 2")],
         [(0, 4, VOICE, "line 1"), (10, 11.5, VOICE, "line 2")], 12),
    mode("Smart: about 11.5 seconds",
         "The small extra after each line is cut. A scene where nobody speaks stays if it is longer than 3 seconds.",
         [(0, 4.45, VIDEO, "scene 1"), (4.45, 9.45, VIDEO, "5 s without talking: stays"), (9.45, 11.45, VIDEO, "scene 2")],
         [(0.2, 4.2, VOICE, "line 1"), (9.65, 11.15, VOICE, "line 2")], 11.45),
    mode("Speech only: about 6.5 seconds",
         "Only video with a voice stays. When line 1 ends, the video jumps to line 2.",
         [(0, 4.45, VIDEO, "scene 1"), (4.45, 6.45, VIDEO, "scene 2")],
         [(0.2, 4.2, VOICE, "line 1"), (4.65, 6.15, VOICE, "line 2")], 6.45),
    mode("Short clips, 2 s: about 6.5 seconds",
         "Recap style. A 2-second clip plays at 70% speed, then the picture freezes and zooms in until the voice ends. "
         "A long line can get more than one clip.",
         [(0, 2.8, SLOW, "2 s clip, slowed"), (2.8, 4.45, FREEZE, "freeze"), (4.45, 6.45, VIDEO, "scene 2")],
         [(0.2, 4.2, VOICE, "line 1"), (4.65, 6.15, VOICE, "line 2")], 6.45),
    Spacer(1, 6),
    P("<b>Longest clip</b> (2, 3 or 4 s) is only for Short clips. 2 s changes the picture quickly, 4 s is calmer."),
    P("Between two clips the video jumps straight to the next one. Cut to voice never adds transitions."),

    KeepTogether([
        P("If the voice is longer than its scene", h2),
        table([
            ["Choice", "What the app does"],
            ["<b>Off</b>", "Slows the video, but never below 60% speed. If that is not enough, the voice goes a little faster (at most 1.15x)."],
            ["<b>Smart, Speech only</b>", "The same. If it is still not enough, the last picture is held until the voice ends."],
            ["<b>Short clips</b>", "Slows the clips and holds the last picture. The voice keeps its normal speed."],
        ], [0.26, 0.74]),
    ]),

    KeepTogether([
        P("3. Default Edit: transitions and zooms", h1),
        P("Tap <b>Apply Default</b> to add effects. They never change the length of the video."),
        *bullets([
            "The first effect comes at second 3. Each effect lasts 2 seconds, then 2 seconds of normal video follow.",
            "Each effect is a <b>wave transition</b> or a <b>freeze that zooms in</b>, in a random order.",
            "There are never two freezes in a row, and at most two waves in a row.",
            "Apply Default again gives a new order. <b>My Default</b> uses your own pattern.",
        ]),
    ]),
    Spacer(1, 4),
    KeepTogether([
        P("Cut to voice and Default Edit side by side", h2),
        table([
            ["", "Cut to voice", "Default Edit"],
            ["<b>Its job</b>", "Choose which video stays", "Make the video look more lively"],
            ["<b>Changes the length</b>", "Yes, usually shorter", "No"],
            ["<b>Zoomed freeze</b>", "Short clips: often. Smart and Speech only: when a voice is much too long", "Yes"],
            ["<b>Transitions</b>", "No", "Yes (wave)"],
            ["<b>Needs a voice</b>", "Yes", "No"],
        ], [0.24, 0.42, 0.34]),
    ]),

    KeepTogether([
        P("4. Which one should I choose?", h1),
        table([
            ["You want", "Choose"],
            ["A recap like other channels", "Suggest story + <b>Short clips</b>"],
            ["A short video without many freezes", "Suggest story + <b>Speech only</b>"],
            ["A translated film that keeps its fights and chases", "Translate dialogue + <b>Smart</b>"],
            ["The whole video", "<b>Off</b>, with Default Edit if it looks too plain"],
        ], [0.5, 0.5]),
        Spacer(1, 6),
        P("With Suggest story, Smart often looks almost the same as Speech only, because the story lines usually cover the whole video."),
    ]),
    KeepTogether([
        P("Make a recap, step by step", h2),
        *steps([
            "Open the video and choose <b>Suggest story</b>. Type a tone if you want one.",
            "Wait for the Burmese lines and the voice.",
            "Under <b>Cut to voice</b>, choose <b>Short clips</b>.",
            "Watch it. Short clips already has many cuts and freezes, so add <b>Apply Default</b> only if it looks too plain.",
            "Tap <b>Export</b>. Only Cancel works until it is finished.",
        ]),
        P("You can change Cut to voice at any time. Your original video is never changed. It uses no Gemini credit, "
          "unless you edited lines that need a new voice.", note),
    ]),
]


def footer(canvas, doc):
    canvas.saveState()
    canvas.setFont("Helvetica", 8.5)
    canvas.setFillColor(GREY)
    canvas.drawString(18 * mm, 10 * mm, "MovieCap: voice, cuts and effects")
    canvas.drawRightString(A4[0] - 18 * mm, 10 * mm, f"Page {doc.page}")
    canvas.restoreState()


SimpleDocTemplate(
    OUT, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=18 * mm,
    title="MovieCap: voice, cuts and effects", author="MovieCap",
).build(story, onFirstPage=footer, onLaterPages=footer)
