"""Makes docs/MovieCap-Bug-Notes.pdf (needs: pip install reportlab).

Run: python docs/source/make-bug-notes-pdf.py docs/MovieCap-Bug-Notes.pdf
New bug: add a dict at the end of `bugs`, then update Part C if useful.
"""
import sys
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    KeepTogether,
    PageBreak,
    Paragraph,
    Preformatted,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

OUT = sys.argv[1]

ss = getSampleStyleSheet()
PURPLE = colors.HexColor("#6D28D9")
GREY = colors.HexColor("#4B5563")

title = ParagraphStyle("t", parent=ss["Title"], textColor=PURPLE, fontSize=24, leading=30)
sub = ParagraphStyle("s", parent=ss["Normal"], textColor=GREY, fontSize=11, leading=15)
h1 = ParagraphStyle("h1", parent=ss["Heading1"], textColor=PURPLE, fontSize=17, leading=22, spaceBefore=6, spaceAfter=8)
h2 = ParagraphStyle("h2", parent=ss["Heading2"], fontSize=13.5, leading=17, spaceBefore=10, spaceAfter=4)
body = ParagraphStyle("b", parent=ss["Normal"], fontSize=10.5, leading=15, alignment=TA_LEFT, spaceAfter=4)
label = ParagraphStyle("l", parent=body, leftIndent=0)
bullet = ParagraphStyle("bu", parent=body, leftIndent=14, bulletIndent=4)
note = ParagraphStyle("n", parent=body, backColor=colors.HexColor("#F3F0FF"), borderPadding=6, spaceBefore=6, spaceAfter=10)
code = ParagraphStyle("c", parent=ss["Code"], fontSize=8.6, leading=11.5, leftIndent=8, backColor=colors.HexColor("#F3F4F6"), borderPadding=5, spaceBefore=3, spaceAfter=8)


def P(text, style=body):
    return Paragraph(text, style)


def B(items):
    return [Paragraph(t, bullet, bulletText="•") for t in items]


def C(text):
    return Preformatted(text.strip("\n"), code)


# ---------------- The bugs (Part B) ----------------
bugs = [
    dict(
        n=1, title="The video froze on slowed parts", commit="9e672ca",
        problem="During preview, the video stopped and hung on parts that the Burmese voice had slowed down.",
        found="logcat showed <i>C2BqBuffer consecutive failures</i> from the phone's video decoder at the moment "
              "of the freeze. Several first guesses did NOT help: a small seek, turning the audio track off, "
              "reloading the video, rebuilding the view.",
        cause="expo-video copies the play speed back into the app when the player confirms it. We changed the "
              "speed again before the last change was confirmed (and set preservesPitch every time), so the "
              "changes bounced back and forth until the player locked up.",
        fix="Change the speed only once at a time, wait, check it, and retry if needed. Set preservesPitch only once.",
        lesson="When a library 'echoes' values back, quick repeated changes can fight each other. Make one change, then confirm.",
    ),
    dict(
        n=2, title="The Burmese voice reloaded 39 times / no sound after pause", commit="2104674",
        problem="After a pause, the voice had no sound, and the log showed the voice track loading again and again.",
        found="Counting the 'reload' lines in the log: 39 reloads in a short time.",
        cause="A listener reacted to every status change by seeking the voice, and seeking caused another status change: a loop.",
        fix="Removed that listener. The voice is only re-synced when it drifts a lot, and never while it is loading.",
        lesson="Event A causes B, B causes A: a loop. Count repeated log lines to spot it.",
    ),
    dict(
        n=3, title="The voice skipped the first words after tapping a subtitle line", commit="2104674",
        problem="Tapping a subtitle line jumped there, but the first Burmese words were missing.",
        found="Logging the times showed the drift was measured from an old value, and the voice started late.",
        cause="The time came from React state, which can be a little old. Also the voice needs a moment to start.",
        fix="Read the real time from player.currentTime. Start the voice first, then the video. Fix small drift "
            "with gentle 8% speed changes instead of jumps.",
        lesson="React state is for drawing the screen, not for exact timing. Ask the source (the player) directly.",
    ),
    dict(
        n=4, title="Subtitles appeared late", commit="",
        problem="Subtitles showed a little after the words were spoken.",
        found="The player reports the time only every 0.1 s, and drawing the screen adds a small delay.",
        cause="Two small delays added together.",
        fix="In the preview only, each subtitle is shown 0.2 s early. The exported video is not changed.",
        lesson="Sometimes the right fix is a small, documented adjustment, not a big rewrite.",
    ),
    dict(
        n=5, title="Dragging felt jumpy (white ball, strip, zoomed video, sliders)", commit="9e672ca, b980d5d",
        problem="Dragging with a finger was not smooth.",
        found="Every finger move updated React state, which redrew the whole Edit page many times per second.",
        cause="Too much redrawing on the JavaScript side.",
        fix="Move only the dragged thing with Animated / Reanimated values (on the UI thread), and save to "
            "state only when the finger is lifted. A scroll lock that does not redraw the page.",
        lesson="For smooth gestures, do not set React state on every move. Animate, then save once.",
    ),
    dict(
        n=6, title="Blink when letting go (logo, text, My Default lines, zoomed video)", commit="597786e",
        problem="After dragging, the item flashed back to its old place for one frame.",
        found="Watching slowly: the 'temporary shift' was removed one frame before the new saved position arrived.",
        cause="Two values (the shift and the saved position) switched over in different frames.",
        fix="Let the animated value BE the position, so nothing has to switch over when you let go.",
        lesson="One source of truth for a position. Two values that must change together will blink.",
    ),
    dict(
        n=7, title="A part with Sound off could still be heard", commit="f1c54be",
        problem="With 🔊 Sound off on part 1, its original sound still played.".replace("🔊 ", ""),
        found="Testing two kinds of projects: it failed only in projects with My Default.",
        cause="(1) Those projects play a pre-rendered 'effects preview', and the sound rule was not applied to it. "
              "(2) expo-video bounced the volume value, like the speed in bug 1.",
        fix="Use player.muted for silent parts (it does not bounce), and apply the rule to the effects preview too.",
        lesson="Test every mode of the screen. A rule must apply on every path the user can reach.",
    ),
    dict(
        n=8, title="A short part could not be selected", commit="f1c54be",
        problem="Part 3 (very short) could not be tapped.",
        found="Measuring: the part was 29 dp wide, but two handles' touch areas (30 dp + 44 dp) covered it completely.",
        cause="Invisible touch areas were bigger than the part.",
        fix="A tap without sliding on a handle now selects the spot under the finger.",
        lesson="Touch areas are invisible. When a tap 'does nothing', check what is really on top.",
    ),
    dict(
        n=9, title="Weak blur on the Galaxy Note 8 (Android 11)", commit="65bbbf4",
        problem="The blur looked much weaker on the older phone.",
        found="Comparing the two phones side by side.",
        cause="The blur library works differently below Android 12.",
        fix="Stronger radius and a darker tint on older Android. Tested on the Note 8 on 6 Dec: the exported video has the full blur. "
            "The live preview blur is still lighter there. We accepted that, because a stronger live blur could make an old phone stutter.",
        lesson="Test on old and new phones. Features can behave differently by Android version.",
    ),
    dict(
        n=10, title="A 10-minute video froze the Edit page", commit="876f144",
        problem="After importing a 10-minute 16:9 video: Apply Default was dark, no strip pictures, no timeline, "
                "no progress bar, an added image disappeared, and no home-screen thumbnail. Short reels worked.",
        found="(1) The code showed Apply Default waits for the player to report the video length, which never came. "
              "(2) Using adb, we copied the video from the phone to the computer. (3) A small Python script listed "
              "the MP4 'boxes': 135 moof chunks and a header length of 0 seconds. The working reels had one normal "
              "header and a real length.",
        cause="It was a <b>fragmented (streaming) MP4</b>, the kind some downloaders save. The phone's player cannot "
              "learn its length or seek in it. Not a codec problem, and not because it was long.",
        fix="The app reads only the first few box headers. If it is fragmented, FFmpeg rewrites it as a normal MP4 "
            "(-c copy -movflags +faststart: no quality loss, a few seconds). This runs at import, and once for old "
            "projects. Also a new message: 'This video can't be played on this phone' after 20 s, instead of a frozen page.",
        lesson="When one file fails and others work, compare the files themselves. Look at the data, not only the code.",
    ),
    dict(
        n=11, title="The effects preview failed after adding the piece cache", commit="876f144",
        problem="After the speed change (reuse finished pieces), 'Applying effects' always failed on a new import. Export still worked.",
        found="The Metro log said FFmpeg could not open a piece: <i>No such file or directory</i>. But listing the folder "
              "on the phone showed that file DID exist. First guess: two previews writing the same file at once. "
              "That was fixed, but the error stayed, so the guess was not the main cause.",
        cause="In this version of expo-file-system, <b>File.move() is asynchronous</b> (it returns a Promise). The code did "
              "not 'await' it, so the next FFmpeg step started before the rename was finished. A moment later the file was there.",
        fix="await partial.move(cached). The same missing await was also found and fixed in the video repair (bug 10).",
        lesson="Check whether a function returns a Promise. A missing await gives errors that 'cannot happen'. "
               "And if a fix doesn't remove the error, the first guess was wrong: keep looking.",
    ),
    dict(
        n=12, title="The effects preview was blurry on a 16:9 video", commit="876f144",
        problem="After the speed change, the preview of the 10-minute video looked very soft.",
        found="Calculating the numbers: '360 px wide' is only 360x202 for a landscape video, and the bitrate was scaled "
              "down with the size, from 305 kb/s to about 50 kb/s.",
        cause="The limit used the width, which is wrong for landscape videos; the bitrate became tiny.",
        fix="Limit the SHORT side to 360 px (640x360 landscape, 360x640 portrait) and use at least 600 kb/s. Export unchanged.",
        lesson="Test with different shapes (portrait and landscape). Do the math for the worst case.",
    ),
    dict(
        n=13, title="'Applying effects' took about 10 minutes for a 10-minute video", commit="876f144",
        problem="The first preview of a long video took very long, and every small change started it all again.",
        found="Measuring, not guessing: the finish time of each piece file on the phone (ls --full-time). 196 pieces, "
              "each about 1.3 to 2 s, nearly the same for a 3 s or 10 s piece. Then the final join took about 4 minutes.",
        cause="Most of the time was start-up cost for each FFmpeg run, done one by one. Then the whole video was encoded a second time.",
        fix="(A) Keep finished pieces and reuse them after a change. (B) Lighter preview. (C) Make the strip pictures only once. "
            "(D) Make 3 pieces at the same time. (E) Join the pieces without encoding again. The export is unchanged.",
        lesson="Measure where the time goes before optimising. The slow part is often not where you think.",
    ),
    dict(
        n=14, title="'Maximum update depth exceeded' (still being investigated)", commit="not committed",
        problem="A React warning appeared twice while opening a project.",
        found="The log had no component name. We added a temporary, development-only logger that records the component "
              "(React's captureOwnerStack), then opened the same project and played it using adb taps. It did not happen again.",
        cause="Not known yet. It happened while code was being live-reloaded (Fast Refresh), which can cause this. Not proven.",
        fix="None yet. The logger stays in the development build (never committed) until it happens again.",
        lesson="It is fine to say 'not solved yet'. Collect better information instead of guessing a fix.",
    ),
    dict(
        n=15, title="The Note 8 looked stuck at a freeze, with strange words on the video", commit="037b694",
        problem="On the Note 8, the picture seemed to get stuck a few seconds into the video while the voice went on. "
                "Then the video jumped forward. Strange, unreadable words appeared on the picture.",
        found="Two guesses were wrong: the effects preview file (but it also happened with Original), and a phone that was too busy. "
              "Your <b>screenshots</b> solved it: the 'stuck' moment was exactly the freeze effect from Apply Default (0:03 to 0:06).",
        cause="Mostly not a bug. The freeze effect holds the picture while the sound goes on. Before the effects preview is ready, "
              "the app shows a simple still picture, which looks stuck. The strange words were our own label ('Freeze preview'), "
              "shown <b>backwards</b> because the video was mirrored.",
        fix="Removed the label. We kept the freeze effect, because it is part of the design.",
        lesson="Ask for a screenshot early. One picture can replace many guesses. And if users think a feature is a bug, "
               "improve how it looks.",
    ),
    dict(
        n=16, title="'Install the latest app build' when exporting", commit="none (wrong app was open)",
        problem="Export said that the latest app build was needed, although the phone had MovieCap installed.",
        found="The Metro log said <i>Export needs the MovieCap app (not available in Expo Go)</i>. After connecting with adb we "
              "saw that the installed MovieCap was the preview APK, so it was Expo Go that had connected to the computer.",
        cause="The project was open in <b>Expo Go</b>. Expo Go has only Expo's own native code. It does not have our Kotlin "
              "and FFmpeg module, so it cannot export.",
        fix="No code change. We installed the development build over the preview APK (the projects were kept) and opened that.",
        lesson="Before you debug the code, check which app and which version is really running.",
    ),
    dict(
        n=17, title="Export failed when the voice was changed during the export", commit="037b694",
        problem="An export failed near its end. Later the same export worked.",
        found="You remembered adding a subtitle and its voice during the export. The Metro log agreed: FFmpeg stopped with "
              "<i>voice-....m4a: No such file or directory</i>.",
        cause="Apply changes made a new voice file and deleted the old one. The running export still needed the old file for its "
              "last step, mixing the sound.",
        fix="(A) Each export copies the voice into its own work folder at the start. (B) The app keeps a list of files used by "
            "running jobs. A file on that list is deleted only after the job is done. (C) Only one export at a time, and a project "
            "can't be deleted while it is exporting. Automatic tests check the list.",
        lesson="A long background job must own its files, or protect them. After one bug like this, search the whole app for the "
               "same mistake.",
    ),
    dict(
        n=18, title="The app crashed when joining a video", commit="75608e9",
        problem="Tapping 'Join to end of main video' closed the whole app.",
        found="logcat showed that the crash was inside FFmpeg, where it sets up its filters. FFmpeg's own messages just before the "
              "crash pointed to our filter text.",
        cause="The blurred background used a filter called <b>boxblur</b>. The small FFmpeg version inside the app does not include "
              "it. In this version, an unknown filter crashes the app instead of giving an error.",
        fix="Make the blur the same way as our Blur tool: shrink the picture, soften it with avgblur, and make it big again. "
            "A test now fails if boxblur is used here again.",
        lesson="A library on the phone can be smaller than the one in the documentation. Use parts that you know are in your build. "
               "try/catch cannot stop a native crash.",
    ),
    dict(
        n=19, title="A small part was hard to pick up and move", commit="75608e9",
        problem="Long-pressing a short part did not show the hand, so the part could not be moved.",
        found="Looking at what is on top of the part: two blue handles (each about 30 dp of touch area) and the white line "
              "covered almost all of it.",
        cause="The long-press landed on a handle, and handles did not know about long-press. This is the same kind of problem as bug 8.",
        fix="Your idea: tap to select, then long-press to pick it up. Long-press now also works on the handles and the white line. "
            "The part gets bigger, shows a hand and its number, and the phone vibrates.",
        lesson="Test touch features with the smallest item, not only with a big one. Users often have the best design ideas.",
    ),
    dict(
        n=20, title="After an export, Play did not work and the video was gone", commit="8adc381",
        problem="After an export, pressing Play started the voice and stopped it at once. The main video was not shown. Leaving the "
                "Edit page and coming back fixed it.",
        found="The phone log showed the order of events. 20:53:18: Android took a video decoder away for the export. 20:54:55: the "
              "player crashed with <i>flush() is valid only at Executing states; currently at Released state</i>.",
        cause="A phone has only a few hardware video 'slots' (decoders and encoders). When the export needed one, Android took it from "
              "our preview. The player stayed broken, and the voice stopped because the video was not playing. "
              "Coming back to the page made a new player.",
        fix="When a player breaks, the app loads the video again at the same place. It waits if an export is running, so the "
            "repair can't harm the export. The first version was not enough: the log showed one video on a slow <b>software</b> "
            "decoder. So the app now loads it once more when nothing is rendering and the video is paused.",
        lesson="The system can take hardware away at any time, so plan how to recover. After a fix, read the log again: "
               "'it plays' does not mean that everything is right.",
    ),
    dict(
        n=21, title="After moving a part, its voice was in the wrong place", commit="8adc381",
        problem="A video was split into three parts and the middle part was moved to the end. Part 3 was then silent, and its "
                "voice played at the end, even after the video had finished.",
        found="We copied the database from the phone and read the times of the parts and lines. The last line was only 0.18 s long, "
              "but it had a long voice. It began just 0.18 s before the split.",
        cause="Our rule was: a line goes with the part where it <b>starts</b>. Almost all of this line was in part 3, but it started "
              "in part 2, so it moved away with part 2.",
        fix="New rule: a line goes with the part where <b>most</b> of it is. Undo gives a shortened line its full time back. "
            "The Move message warns you if a long line is spoken across a split. New tests copy this exact case.",
        lesson="A simple rule can fail at the edges. Test items that cross a border. The first explanation, 'this part has no voice "
               "line', was probably wrong too: check the data before you say that something is normal.",
    ),
    dict(
        n=22, title="A tool did nothing for 26 seconds while the video played", commit="a11512b",
        problem="Apply Default was tapped while the video was playing. The change came 26 seconds later, or after pausing.",
        found="We measured on the phone. In the development build one redraw of the player took about 150 ms, and it was redrawn 10 times "
              "a second. That is more work than one second has room for.",
        cause="The JavaScript thread was always busy, so the answer from the database had to wait. The page showed the change only after "
              "it was saved.",
        fix="Show the change at once and save it in the background. Redraw the player about 4 times a second while it plays. "
            "The old preview also plays on until the new one is ready: the stop went from about 3 s to 0.7 s.",
        lesson="JavaScript does one thing at a time. If drawing fills all its time, everything else waits. Show the result first, save after.",
    ),
    dict(
        n=23, title="A freeze of Default Edit was black", commit="a11512b",
        problem="Some freezes showed a black picture for seconds instead of the scene.",
        found="We looked at the video picture by picture: at some scene changes there was one single black picture.",
        cause="The freeze held exactly the first picture of the scene. One black picture is too short to see in a playing video, but a "
              "freeze holds it for seconds.",
        fix="The freeze takes the picture 0.1 s later. We checked an exported video: no freeze was black.",
        lesson="Real videos are not perfect. Do not trust the first picture after a cut.",
    ),
    dict(
        n=24, title="Green pictures after moving a part", commit="a11512b, 9fe8415",
        problem="After a part was moved, some small pictures on the Trim strip were solid green. A freeze could be green too.",
        found="We copied the moved video to the computer and checked it: it was healthy. The phone log showed no error either. So only "
              "the phone's way of taking single pictures failed.",
        cause="A video stores a full picture (a <b>key frame</b>) only sometimes, and small changes between them. For videos that our app "
              "wrote, this phone gave green for some pictures between two key frames.",
        fix="Our videos have a key frame every second, so the app now takes these pictures at whole seconds.",
        lesson="'No error' does not mean 'correct'. Test the file and the tool that reads it separately, to see which one is wrong.",
    ),
    dict(
        n=25, title="'This video can't be played', but the video was fine", commit="9fe8415",
        problem="After a part was moved, the screen said the video can't be played. When the preview reached 100%, everything worked.",
        found="Our log had a line 'loaded' for the finished preview, but never for the moved video. The library's code showed that "
              "'loaded' is sent only once. After the fix, a new log line proved it: <i>loaded, but the event was missed</i>.",
        cause="The phone was so busy that the video was loaded <b>before</b> the page started to listen. The page waited 20 seconds and "
              "then showed the error.",
        fix="The page still listens, but it also asks the player: 'do you have a video now?'. While a preview is being made, "
            "a small progress card is shown and this error can't appear.",
        lesson="An event can come before you listen. This is a <b>race condition</b>. We had seen this message before and thought it only "
               "happened during development. That was wrong: check such guesses too.",
    ),
    dict(
        n=26, title="After several moves, the logo was only in one part", commit="fc29071",
        problem="In a test, a logo, a blur and a text covered the whole video. After the third move they covered only the last part.",
        found="We saw it in a screenshot while testing something else. The log showed the video's length growing: "
              "59.56 s, 59.57 s, 59.63 s.",
        cause="Every move saves the video again, and the new file is a tiny bit longer. The rule 'this layer lasts until the end' allowed "
              "only 0.05 s of difference. After some moves the difference was bigger, so the logo was cut like a short layer.",
        fix="The rule allows 0.3 s, and such a layer is made as long as the video again at each move, so the difference can't grow. "
            "A test moves a part 10 times. It fails with the old limit and passes now.",
        lesson="Small errors add up when an action is repeated. Test an action many times, not only once.",
    ),
    dict(
        n=27, title="Suggest story: 6 seconds without voice and subtitle", commit="39e7929",
        problem="In a new story the voice and the subtitles were missing from about second 18 to 24.",
        found="We read the saved lines in the phone's database. Nothing was lost: the line for that scene was there, but it was marked "
              "as a <b>commentary</b>.",
        cause="A commentary freezes the picture while it is spoken. Gemini used it for the only line of a whole scene. After the freeze "
              "the scene played, and no line was left for it.",
        fix="If a commentary would leave more than 2 s of silence, the app makes it a normal line. Gemini is also told to write a line "
            "for the scene after a freeze. Tests use the times from this video; a new answer from Gemini was not checked yet "
            "when this was written.",
        lesson="Do not trust the answer of an AI or a server without checking it. Better instructions help, but the app must also "
               "handle an answer that does not follow them.",
    ),
    dict(
        n=28, title="The voice said a line twice, and a subtitle came too early", commit="33002e5",
        problem="In the APK, at about 7 s the subtitle came before its voice. After the user edited two subtitles, the voice said "
                "the end of the 7 s line again while the next subtitle (11 s) was shown.",
        found="We read the project from the phone's database and measured every voice file. The 11 s line has 69 letters, but its "
              "voice was 9.4 s long, about twice what it needs. We compared the sound: the start of the 11 s file matched the end of "
              "the 7 s file. The user heard the same words, so the guess was confirmed twice.",
        cause="To save requests, Gemini speaks up to 6 lines in one answer, and the app cuts the answer into one piece per line at "
              "the pauses. It used the <b>longest</b> pauses. But Gemini's pause <b>between</b> two lines can be shorter than a pause "
              "<b>inside</b> a line, so the end of one line went into the next line's piece. When the user edited the 7 s line, it "
              "was spoken again with all its words, so those words were now in two files.",
        fix="The app now cuts at the pause <b>nearest</b> to where each line should end, judged by its share of the letters (a longer "
            "pause counts a little more). A piece that is far too long for its words is spoken again. A new test copies this case: "
            "it fails with the old code and passes now. A new voice for the same video was cut correctly.",
        lesson="'Pick the biggest' is a weak rule when you know where the answer should be. Use what you know (here: the length of "
               "each line). And measure the data: a file twice as long as expected told us where to look.",
    ),
    dict(
        n=29, title="Subtitle before the voice when a line has to wait", commit="33002e5",
        problem="With Cut to voice set to Off, a subtitle could show before its voice.",
        found="Not seen by the user first: found by reading the code while looking for bug 28.",
        cause="Two voices never play at the same time. When a line is long, the next voice waits until it ends (the video waits too). "
              "But the subtitle always started at the line's own time. Cut to voice already used the time the voice was really "
              "heard; Off did not.",
        fix="Every voice now saves when each line is really heard, and the subtitle uses that time. A line that waits shows its "
            "subtitle late too. Tests check both a waiting line and a short one.",
        lesson="When two modes do the same job, check that both use the same rule. Here one mode was right and the other was not.",
    ),
    dict(
        n=30, title="The phone stuck on 'Reloading...' (our test setup, not the app)", commit="none (setup)",
        problem="The development app on the phone showed 'Reloading...' and never opened.",
        found="Metro's log said: <i>Failed to connect to 192.168.0.158:8081 ... ECONNABORTED</i>. So the app was fine; the phone could "
              "not reach the computer over Wi-Fi.",
        cause="The Wi-Fi connection between the phone and the computer was refused or dropped (for example by the network or a firewall).",
        fix="We sent the connection through the debugging link instead: <i>adb reverse tcp:8081 tcp:8081</i>, then opened the app "
            "with <i>localhost:8081</i>. It loaded at once.",
        lesson="Read the first error line before changing code. Not every problem is in the app: the tools and the network can fail too.",
    ),
]
story = []

# ---------------- Cover ----------------
story += [
    Spacer(1, 30 * mm),
    P("MovieCap: Bugs We Fixed", title),
    P("How each problem was found, why it happened, how it was fixed, and what it teaches", sub),
    Spacer(1, 8 * mm),
    P("Learning notes, December 2026 (3 to 9 Dec). Written in simple English for interview practice.", sub),
    Spacer(1, 12 * mm),
    P("<b>How to use these notes</b>", h2),
    *B([
        "Every bug has the same five parts: <b>Problem</b> (what you saw), <b>How we found it</b>, "
        "<b>Cause</b> (the real reason), <b>Fix</b>, and <b>Lesson</b>.",
        "Part A explains how we watch the phone (logs, files, screenshots). Most bugs were found this way.",
        "In an interview, tell one story in about one minute: problem, how you found it, cause, fix, lesson.",
        "Be honest: the code was written with help from an AI assistant (Claude). Your job was to test on real "
        "phones, describe what was wrong, decide the behaviour, and check the fix. Understanding these stories "
        "is what makes them yours.",
    ]),
    Spacer(1, 6 * mm),
    P("<b>Contents</b>", h2),
    *B([
        "Part A: How we watch the phone (logs, files, screenshots)",
        f"Part B: The bug stories ({len(bugs)})",
        "Part C: A simple debugging checklist",
        "Part D: Telling a bug story in an interview",
        "Part E: What we made smoother on 9 Dec",
    ]),
    PageBreak(),
]

# ---------------- Part A ----------------
story += [
    P("Part A: How we watch the phone", h1),
    P("A phone app runs on the phone, not on the computer. So when something goes wrong, we need a way to "
      "<b>see inside the phone</b>. We used three windows into it:"),
]
cell = ParagraphStyle("cell", parent=body, fontSize=9, leading=12, spaceAfter=0)
rows = [
        ["Window", "What it shows", "Tool"],
        ["Metro log", "Your app's own messages: console.log, console.warn, console.error", "Metro dev server (npx expo start)"],
        ["Phone log (logcat)", "Everything on the phone: your app, Android, the video player, FFmpeg", "adb logcat"],
        ["Phone files", "The real files the app made: videos, pieces, the database", "adb run-as / exec-out"],
]
# Paragraphs wrap inside their cell (plain text would run into the next one).
t = Table(
    [rows[0]] + [[P(c, cell) for c in row] for row in rows[1:]],
    colWidths=[32 * mm, 85 * mm, 50 * mm],
)
t.setStyle(TableStyle([
    ("BACKGROUND", (0, 0), (-1, 0), PURPLE),
    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
    ("FONTSIZE", (0, 0), (-1, -1), 9),
    ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#D1D5DB")),
    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F9FAFB")]),
]))
story += [t, Spacer(1, 4 * mm)]

story += [
    P("A1. The Metro log", h2),
    P("When the phone runs the <b>development build</b>, it loads the JavaScript from Metro on the computer. "
      "Every console.log / warn / error from the app is printed by Metro. We saved Metro's output to a file so "
      "we could search it later:"),
    C("npx expo start --dev-client --port 8081 > \"$TEMP/metro.log\" 2>&1\n\n"
      "# later: find warnings and errors\n"
      "grep -n \"WARN\\|ERROR\" \"$TEMP/metro.log\" | tail -20"),
    P("Example: the line <i>WARN Edited preview failed ... No such file or directory</i> told us exactly which "
      "file FFmpeg could not open (bug 11)."),

    P("A2. Connecting the phone with wireless debugging (adb)", h2),
    P("<b>adb</b> (Android Debug Bridge) is a program on the computer that talks to the phone. "
      "On this PC it is at <font face='Courier'>~/AppData/Local/Android/Sdk/platform-tools/adb.exe</font>. "
      "We connect over Wi-Fi, so no cable is needed. Phone and computer must be on the <b>same Wi-Fi</b>."),
    P("<b>One-time setup on the phone</b>"),
    *B([
        "Settings, About phone, Software information: tap <b>Build number</b> 7 times. This turns on Developer options.",
        "Settings, Developer options: turn on <b>Wireless debugging</b>.",
    ]),
    P("<b>Pairing (needed again when the pairing expires)</b>"),
    *B([
        "On the phone: Wireless debugging, <b>Pair device with pairing code</b>. A pop-up shows an IP:port and a 6-digit code. Keep it open.",
        "On the computer, pair and then connect. The <b>pairing port</b> and the <b>connect port</b> are different numbers.",
    ]),
    C("adb mdns services                     # lists the phone's pairing and connect ports\n"
      "adb pair 192.168.0.159:35151 197664   # pairing port + 6-digit code\n"
      "adb connect 192.168.0.159:38385       # connect port (Wireless debugging screen)\n"
      "adb devices                           # the phone should be listed as: device"),
    P("On 4 Dec the old pairing stopped working (\"failed to connect\"). Pairing again with a new code fixed it. "
      "The ports change every time Wireless debugging is turned off and on.", note),

    P("A3. Reading the phone log (logcat)", h2),
    C("adb logcat -c                          # clear old lines (start fresh)\n"
      "adb logcat -d -s ReactNativeJS:V       # only our app's JavaScript messages\n"
      "adb logcat -d | grep -i \"maximum update\"   # search everything for a word\n"
      "adb logcat -d | grep C2BqBuffer        # video decoder messages (bug 1)\n"
      "adb logcat -d | grep \"Playback error\"   # the video player crashed (bug 20)"),
    *B([
        "<b>-d</b> prints what is there and stops (without it, logcat keeps running).",
        "<b>-s ReactNativeJS:V</b> shows only the app's JavaScript lines.",
        "Native messages (video player, FFmpeg, Android) are also in logcat. Bug 1 was found from "
        "<i>C2BqBuffer consecutive failures</i> from the video decoder, which never appears in Metro.",
        "Tip: write down the time the problem happened. Log lines start with the time, so you can find the right place.",
    ]),

    P("A4. Looking at the app's files on the phone", h2),
    P("Android keeps each app's files private. With the development build (which is \"debuggable\") we can read "
      "them using <b>run-as</b>:"),
    C("# list the projects, newest last\n"
      "adb shell run-as com.joseph.movierecap ls -la files/projects/\n\n"
      "# copy a video from the phone to the computer\n"
      "adb exec-out run-as com.joseph.movierecap cat files/projects/<id>/original.mp4 > long.mp4\n\n"
      "# copy the database (and its -wal file) to read it on the computer\n"
      "adb exec-out run-as com.joseph.movierecap cat files/SQLite/moviecap.db > moviecap.db\n\n"
      "# see when each preview piece was finished (great for timing)\n"
      "adb shell run-as com.joseph.movierecap ls -la --full-time cache/edited-previews/<id>/pieces"),
    P("run-as only works with the <b>development build</b>. A normal (preview or Play Store) APK is not "
      "debuggable, so these commands are refused there.", note),

    P("A5. Screenshots and taps from the computer", h2),
    C("adb exec-out screencap -p > screen.png   # see the phone's screen\n"
      "adb shell input tap 540 965              # tap at x=540, y=965 (e.g. Play)\n"
      "adb shell date                           # the phone's clock, to match log times"),
    P("We used these to try to reproduce the \"Maximum update depth\" warning without asking you to tap (bug 14)."),
    PageBreak(),
]

story.append(P("Part B: The bug stories", h1))
for b in bugs:
    head = f"Bug {b['n']}. {escape(b['title'])}"
    commit = f"<font color='#6B7280'>Commit: {b['commit']}</font>" if b["commit"] else ""
    block = [P(head, h2)]
    if commit:
        block.append(P(commit, body))
    rows = [
        ("Problem", b["problem"]),
        ("How we found it", b["found"]),
        ("Cause", b["cause"]),
        ("Fix", b["fix"]),
        ("Lesson", b["lesson"]),
    ]
    data = [[P(f"<b>{k}</b>", label), P(v, body)] for k, v in rows]
    tbl = Table(data, colWidths=[30 * mm, 137 * mm])
    tbl.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LINEBELOW", (0, 0), (-1, -2), 0.3, colors.HexColor("#E5E7EB")),
        ("BACKGROUND", (0, 4), (-1, 4), colors.HexColor("#F3F0FF")),
        ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#D1D5DB")),
        ("LEFTPADDING", (0, 0), (-1, -1), 5),
        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
    ]))
    block.append(tbl)
    story.append(KeepTogether(block))
    story.append(Spacer(1, 3 * mm))

story.append(PageBreak())

# ---------------- Part C ----------------
story += [
    P("Part C: A simple debugging checklist", h1),
    P("This is the order we followed in almost every bug above."),
    *[Paragraph(t, bullet, bulletText=f"{i}.") for i, t in enumerate([
        "<b>Describe it exactly.</b> What did you do, what did you expect, what happened? Which phone? Which video? "
        "Which app version (bug 16)? A screenshot helps (bug 15).",
        "<b>Make it happen again.</b> Find the smallest steps that always show the bug (e.g. 'only videos with My Default').",
        "<b>Compare a working case with a broken one.</b> Reels worked, the 10-minute video did not (bug 10).",
        "<b>Look at the logs.</b> Metro for app messages, logcat for the player and Android (Part A).",
        "<b>Look at the real data.</b> Copy the file or database from the phone and inspect it (bugs 10, 11, 21, 24, 27, 28).",
        "<b>Measure.</b> Times, sizes, counts (39 reloads, 196 pieces, 29 dp). Numbers beat guesses (bugs 2, 8, 13).",
        "<b>Form one guess and test it.</b> If the fix does not remove the error, the guess was wrong (bugs 11, 15).",
        "<b>Fix the cause, not the symptom.</b> Then add a test if possible, check nothing else broke, and read the log again (bug 20).",
        "<b>Write it down.</b> Problem, cause, fix, lesson. These notes are the result.",
    ], start=1)],
    Spacer(1, 4 * mm),
    P("Common causes we met", h2),
    *B([
        "<b>Missing await</b> on a function that returns a Promise (bug 11).",
        "<b>Values that bounce</b> between the app and a native library (bugs 1, 7).",
        "<b>Loops</b> where event A triggers B and B triggers A (bug 2).",
        "<b>Too many redraws</b> in React during gestures (bug 5) or while playing (bug 22).",
        "<b>An event that comes before you listen</b> (bug 25).",
        "<b>Small differences that add up</b> (bug 26).",
        "<b>An AI answer that was not checked</b> (bug 27).",
        "<b>'Pick the biggest' instead of 'pick the closest'</b> when you know where the answer should be (bug 28).",
        "<b>Two modes that should follow the same rule, but don't</b> (bug 29).",
        "<b>The tools, not the app</b>: the phone can't reach the computer (bug 30).",
        "<b>Two values that must change in the same frame</b> (bug 6).",
        "<b>Unusual input files</b>: different format, size or shape (bugs 10, 12).",
        "<b>Different phones / Android versions</b> (bug 9).",
        "<b>Two jobs sharing one thing</b>: a file (bug 17) or the phone's video hardware (bug 20).",
        "<b>Touch areas on top of each other</b> (bugs 8, 19).",
        "<b>A native library that is smaller than you think</b> (bugs 16, 18).",
        "<b>Rules that fail at the edges</b>: a line that crosses a split (bug 21).",
    ]),
    PageBreak(),
]

# ---------------- Part D ----------------
story += [
    P("Part D: Telling a bug story in an interview", h1),
    P("Use 5 short sentences. Example with bug 10:"),
    *[Paragraph(t, bullet, bulletText=f"{i}.") for i, t in enumerate([
        "<b>Problem:</b> \"A user imported a 10-minute video and the edit screen froze: no timeline, buttons disabled.\"",
        "<b>Investigation:</b> \"Short videos worked, so I compared the files. I copied the video off the phone with adb and "
        "listed its MP4 boxes with a small script.\"",
        "<b>Cause:</b> \"It was a fragmented MP4 with a length of zero in the header, so Android's player could never report its duration.\"",
        "<b>Fix:</b> \"At import, the app detects that layout and remuxes it with FFmpeg into a normal MP4, without "
        "re-encoding, and shows a clear message if a video still can't play.\"",
        "<b>Lesson:</b> \"When one input fails and others work, inspect the data itself, not only the code.\"",
    ], start=1)],
    Spacer(1, 4 * mm),
    P("Questions they may ask, and short answers", h2),
    *B([
        "<b>\"Did you write this yourself?\"</b> Be honest: \"I built it with an AI assistant. I tested on real phones, found and "
        "described the bugs, made the design decisions, and I can explain how each fix works.\"",
        "<b>\"Why not just make the timeout longer?\"</b> (bug 10) Because the player would never get a length from that file. "
        "Waiting longer does not fix the cause.",
        "<b>\"How do you know the export is not affected?\"</b> (bug 13) The changes are options used only by the preview; the "
        "export code path still uses one piece at a time and the full final encode. Tests check the command lines.",
        "<b>\"What would you do next?\"</b> Find bug 14's component with the logger.",
        "<b>\"How do you stop old bugs from coming back?\"</b> Automatic tests. The project has 280 (on 10 Dec), and some of them "
        "copy real bugs, such as 18, 21, 26, 27 and 28.",
    ]),
    Spacer(1, 6 * mm),
    P("Practice idea: each day, pick one bug and explain it out loud in one minute, without reading. "
      "Then open the commit on GitHub and find the lines that fixed it.", note),
    PageBreak(),
]

# ---------------- Part E ----------------
smoother = [
    ["Where", "Before", "Now"],
    ["Tools while the video plays", "A change could wait 26 s or more", "It shows at once and is saved in the background"],
    ["A new effects preview", "The video stopped for about 3 s", "The old preview plays on; one stop of about 0.7 s"],
    ["Making a smooth preview", "A dark screen over the video", "A small card with a progress bar; the picture stays visible"],
    ["Applying effects", "A line of text under the video", "The same small card; you can keep playing and editing"],
    ["Export", "You could still play and edit, and that could disturb the export",
     "A card over the page: only Cancel works, and the video pauses"],
    ["Cancel an export", "Did nothing while the subtitles were being drawn", "Should work then too (changed in the code, not tried on the phone at that moment yet)"],
    ["Export and preview together", "Both could run and fight for the phone's video hardware", "The preview waits until the export is finished"],
    ["Trim strip", "Disappeared for a moment after a move, and the page jumped", "Keeps its place until the pictures come"],
    ["Split parts", "Hard to see where one part ends", "Round corners and a blue border; the selected part is yellow"],
    ["AI Dub after an import", "Started by itself", "You choose Translate dialogue or Suggest story first"],
]
e = Table(
    [smoother[0]] + [[P(f"<b>{r[0]}</b>", cell), P(r[1], cell), P(r[2], cell)] for r in smoother[1:]],
    colWidths=[42 * mm, 60 * mm, 65 * mm],
)
e.setStyle(TableStyle([
    ("BACKGROUND", (0, 0), (-1, 0), PURPLE),
    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
    ("FONTSIZE", (0, 0), (-1, -1), 9),
    ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#D1D5DB")),
    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F9FAFB")]),
]))
story += [
    P("Part E: What we made smoother on 9 Dec", h1),
    P("Not everything here was a bug. Some of it worked, but did not feel good. We tested on the real phone (a Galaxy A05s): "
      "we tapped, took screenshots, read the log, and looked at the files the app made."),
    e,
    Spacer(1, 4 * mm),
    P("How we decided what to lock", h2),
    *B([
        "<b>Lock the page</b> when the work must not be disturbed and the user waits for a result: export, join, move.",
        "<b>Do not lock</b> when the work is only a preview. It runs after many small changes, and it can be made again at any time.",
    ]),
    P("In an interview: \"I worried that using other tools during an export could cause bugs. We locked the page for exports, "
      "but not for previews, because a lock there would stop the user after every small change.\"", note),
]


def footer(canvas, doc):
    canvas.saveState()
    canvas.setFont("Helvetica", 8)
    canvas.setFillColor(GREY)
    canvas.drawString(18 * mm, 10 * mm, "MovieCap: Bugs We Fixed")
    canvas.drawRightString(A4[0] - 18 * mm, 10 * mm, f"Page {doc.page}")
    canvas.restoreState()


doc = SimpleDocTemplate(
    OUT, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=18 * mm,
    title="MovieCap: Bugs We Fixed", author="MovieCap learning notes",
)
doc.build(story, onFirstPage=footer, onLaterPages=footer)
print("written", OUT)
