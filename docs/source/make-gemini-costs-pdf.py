import sys
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, KeepTogether

out = sys.argv[1]
PURPLE = colors.HexColor("#6D28D9")
LIGHT = colors.HexColor("#F3EEFF")
GREY = colors.HexColor("#555555")

ss = getSampleStyleSheet()
H1 = ParagraphStyle("H1", parent=ss["Title"], fontSize=22, textColor=PURPLE, spaceAfter=4)
SUB = ParagraphStyle("SUB", parent=ss["Normal"], fontSize=11, textColor=GREY, alignment=1, spaceAfter=10)
H2 = ParagraphStyle("H2", parent=ss["Heading2"], fontSize=14, textColor=PURPLE, spaceBefore=12, spaceAfter=6)
P = ParagraphStyle("P", parent=ss["Normal"], fontSize=10.5, leading=15)
SMALL = ParagraphStyle("S", parent=P, fontSize=9, leading=12, textColor=GREY)
CELL = ParagraphStyle("C", parent=P, fontSize=10, leading=13)
CELLB = ParagraphStyle("CB", parent=CELL, fontName="Helvetica-Bold")
HEAD = ParagraphStyle("HD", parent=CELL, fontName="Helvetica-Bold", textColor=colors.white)

def table(rows, widths, head=True):
    data = [[Paragraph(c, HEAD if (head and i == 0) else CELL) for c in r] for i, r in enumerate(rows)]
    t = Table(data, colWidths=widths, repeatRows=1 if head else 0)
    style = [
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CCCCCC")),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]
    if head:
        style.append(("BACKGROUND", (0, 0), (-1, 0), PURPLE))
        for i in range(2, len(rows), 2):
            style.append(("BACKGROUND", (0, i), (-1, i), LIGHT))
    t.setStyle(TableStyle(style))
    return t

W = A4[0] - 36 * mm
s = []
s.append(Paragraph("MovieCap - Gemini AI: Free and Costs", H1))
s.append(Paragraph("What the AI features need, what is free, and what it costs if you pay", SUB))

s.append(Paragraph("1. Which features use Gemini?", H2))
s.append(table([
    ["Feature in MovieCap", "Uses Gemini?", "Needs a key?"],
    ["Import, trim, split, mirror, speed", "No", "No"],
    ["Effects, blur, background, logos, frames, text", "No", "No"],
    ["Your own subtitles (Add Subtitle, typed)", "No", "No"],
    ["Export video / audio", "No", "No"],
    ["Listen &amp; translate (Burmese subtitles)", "Yes", "Yes"],
    ["Suggest story (Burmese narration)", "Yes", "Yes"],
    ["Burmese voice (Apply voice / Apply changes)", "Yes", "Yes"],
], [W * 0.55, W * 0.2, W * 0.25]))
s.append(Spacer(1, 4))
s.append(Paragraph("Without a key you can still edit and export everything. Only the three AI features need a Gemini key.", SMALL))

s.append(Paragraph("2. Get your free key (about 2 minutes)", H2))
for line in [
    "1. In MovieCap, open a video, go to <b>AI Dub</b> and tap <b>Add your free Gemini key</b>.",
    "2. Tap <b>Open Google AI Studio</b> and sign in with your Google (Gmail) account.",
    "3. Tap <b>Create API key</b> and copy it (it starts with <b>AIza...</b>).",
    "4. Go back to MovieCap, paste the key and tap <b>Save</b>. It is saved only on your phone.",
]:
    s.append(Paragraph(line, P))
s.append(Spacer(1, 4))
s.append(Paragraph("Never share your key with other people: anyone with it can use your Gemini limit.", SMALL))

s.append(Paragraph("3. Free plan or paid plan?", H2))
s.append(table([
    ["", "Free plan", "Paid plan (optional)"],
    ["Price", "Free. No card needed.", "No monthly fee. Prepay from <b>US$5 (about RM22)</b>, then pay only for what you use."],
    ["Limit", "A daily limit. It resets about 3-4 pm Malaysia time.", "Much higher limits. Stops when your credit is used up (no surprise bill)."],
    ["Good for", "Trying the app, a few videos a day.", "Many or long videos every day."],
    ["How", "Just create the key.", "In Google AI Studio: turn on billing and add credit."],
    ["Note", "When the limit is reached, wait and try again later.", "Credit you do not use expires after 1 year and is not refunded."],
], [W * 0.16, W * 0.38, W * 0.46]))
s.append(Spacer(1, 4))
s.append(Paragraph("<b>You do NOT need Google AI Pro</b> (the monthly subscription for the Gemini chat app). MovieCap only needs the API key.", P))

cost_head = [Paragraph("4. How much does it cost? (paid plan only)", H2),
    Paragraph("A 'line' is one subtitle line (about 2-5 seconds of speech). A 10-minute video has about 150 lines.", P),
    Spacer(1, 4)]
s.append(KeepTogether(cost_head + [table([
    ["What you do", "Per line", "1-minute video (about 15 lines)", "10-minute video (about 150 lines)"],
    ["Your own subtitles (typed)", "Free", "Free", "Free"],
    ["Listen &amp; translate", "about RM0.002", "about RM0.03", "about RM0.25"],
    ["Suggest story", "about RM0.003", "about RM0.05", "about RM0.45"],
    ["Burmese voice", "about RM0.004", "about RM0.06", "about RM0.60"],
    ["<b>Translate + voice</b>", "<b>about RM0.006</b>", "<b>about RM0.09</b>", "<b>about RM0.85</b>"],
    ["<b>Story + voice</b>", "<b>about RM0.007</b>", "<b>about RM0.11</b>", "<b>about RM1.05</b>"],
    ["<b>Your own subtitles + voice</b>", "<b>about RM0.004</b>", "<b>about RM0.06</b>", "<b>about RM0.60</b>"],
], [W * 0.31, W * 0.19, W * 0.24, W * 0.26])]))
s.append(Spacer(1, 6))
s.append(Paragraph("<b>Example:</b> RM22 (US$5) of credit is enough for about <b>20 or more 10-minute videos</b> with translation and voice.", P))

s.append(KeepTogether([
    Paragraph("5. Tips to use less", H2),
    table([
        ["Tip", "Why it helps"],
        ["Edit lines, then tap <b>Apply changes</b> once", "Only the changed lines get a new voice. The other lines keep theirs for free."],
        ["Fix the words before making the voice", "Every new wording is a new voice for that line."],
        ["Type your own subtitles when you can", "Typing is free. Only the voice uses Gemini."],
        ["Do not tap 'translate again' or 'story again' without need", "It asks Gemini again for the whole video."],
        ["Same video imported again on your phone", "MovieCap reuses the old lines and voice: no new cost."],
    ], [W * 0.45, W * 0.55]),
]))

s.append(Paragraph("6. Please note", H2))
for line in [
    "- These are <b>estimates</b> from Google's prices in December 2026. Burmese text and video pictures can cost more or less, so the real cost can be about 50% higher or lower.",
    "- Google has announced that some prices (including the voice) <b>double from 1 January 2027</b>. Then a 10-minute video costs about RM1.70-2.20.",
    "- RM amounts use about RM4.4 for US$1.",
    "- Your exact use and cost are shown in Google AI Studio.",
    "- On the free plan you pay nothing at all.",
]:
    s.append(Paragraph(line, P))

doc = SimpleDocTemplate(out, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=16 * mm,
                        title="MovieCap - Gemini AI: Free and Costs", author="MovieCap")
doc.build(s)
print("ok")
