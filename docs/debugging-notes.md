# MovieCap – Debugging notes (real cases)

Real bugs found while testing on the phone (Samsung Galaxy A05s), with the
real log lines, the cause, the fix and how it was checked. Use these to
review, and as interview stories.

How the logs were read: phone connected with **Wireless debugging**, then on
the PC: `adb logcat -d | grep ffmpeg-kit` (FFmpeg messages) and
`adb logcat -d | grep -E "FATAL|libc|DEBUG"` (crashes).

---

## 1. Export / preview stuck at 64% (Dec 2026)

**Symptom:** "Applying effects" and Export stopped at 64–65% and never finished.

**Real log** (the same two lines repeated for minutes; frame count never moves):

```
I/ffmpeg-kit: frame=   22 fps=0.1 q=-0.0 size=  512kB time=00:00:00.63 speed=0.00199x
I/ffmpeg-kit: frame=   22 fps=0.4 q=2.0  size=  768kB time=00:00:00.70 speed=0.0129x
...
I/ffmpeg-kit: Output #0, mp4, to '.../render-job-1796109698726/piece-0006.mp4'
I/ffmpeg-kit:   xfade:default -> Stream #0:0 (mpeg4)
```

**What it told us:** FFmpeg was not slow, it was **stuck** (speed falling to
0.002x). It was making *piece 6*, which has an `xfade` transition.

**Cause:** The video is 24.874 s long. Default Edit put a fade transition at
24 s, so the last clip is only 0.87 s. The plan needed **26 frames**, but the
video ran out after about **22**. The phone's FFmpeg 6 `xfade` waits forever
for frames that never come.

**Fix:** `src/services/render/renderPieces.ts` – a clip piece repeats its last
frame if it runs short:
`tpad=stop_mode=clone:stop_duration=…,trim=end_frame=<planned frames>`

**Checked:** rendered the same project on the PC (same length and size):
every piece came out with exactly the planned frames (piece 6: planned 26, got 26).

**Also fixed:** a cancelled preview called `FFmpegKit.cancel()` with no
session id, which stops **all** FFmpeg work on the phone (including an
export). Now it only cancels its own run.

---

## 2. App crash at 65% during export (Dec 2026)

**Symptom:** the app closed by itself when Export reached 65%.

**Real log:**

```
E/ffmpeg-kit: [Parsed_atempo_62] Value 0.010000 for parameter 'tempo' out of range [0.5 - 100]
E/ffmpeg-kit: Error applying option 'tempo' to filter 'atempo': Math result not representable
F/libc    : Fatal signal 11 (SIGSEGV), code 1 (SEGV_MAPERR), fault addr 0x19
F/DEBUG   : Cause: null pointer dereference
F/DEBUG   :   #00 libavfilter.so (avfilter_inout_free+16)
F/DEBUG   :   #01 libffmpegkit.so (init_complex_filtergraph+900)
```

**What it told us:** the final step's sound part asked `atempo` to play at
**0.01× speed**. FFmpeg only allows 0.5–100. On the PC that is just an error;
the phone's FFmpeg 6 **crashes the whole app** instead.

**Cause:** a commentary freeze (video holds for 4 s) is stored as a slowed
part with speed 0.01 and a `pause: true` mark, meaning "silence here". The
helper `partsInRange()` in `src/services/timeline/stretch.ts` rebuilt the
parts with only start / end / speed, so the **pause mark was lost**, and the
freeze was treated as sound slowed to 1%.

**Fix:**
- `partsInRange()` keeps every field (`...p`), so `pause` survives.
- Safety net in `renderPieces.ts`: any part slower than 0.5 becomes silence
  (`aevalsrc`) instead of `atempo`.
- New test: "commentary freezes inside an export range keep their pause mark".

**Checked:** the project's real final step on the PC: output 39.3 s
(video 24.9 s + slowed parts + freeze), as expected.

**Lesson:** an earlier PC test passed the freeze in directly and skipped
`partsInRange()`, so it missed this. Test the **same path the app uses**.

---

## 3. Export slow, then "stuck" at 100% (Dec 2026)

**Symptom:** export much slower than before; at 100% it waited ~2 minutes.

**Real log** (final step):

```
15:34:05  Output #0, mp4, to '.../edit-1796110389451.mp4'
15:38:55  frame= 1173 fps=3.9 ... time=00:00:39.10 speed=0.131x
15:38:56  frame= 1177 fps=3.9 Lsize= 21506kB time=00:00:39.31 speed=0.132x
```

The small pieces took about 30 s; the **final step took almost 5 minutes**
at 3.9 frames per second.

**Measured on the PC** (same project, each effect added alone):

| Final step with…   | Time      |
|--------------------|-----------|
| nothing            | 2.8 s     |
| + blur             | 4.0 s     |
| + 16 subtitles     | 4.3 s     |
| + slowed / freeze  | 7.2 s     |
| **+ neon frame**   | **28.7 s**|
| everything         | 71 s      |

**Cause 1:** the moving neon frame drew a full 1080×1920 rainbow every frame
and blended the **whole picture**, though the frame is a thin border.
**Fix:** draw it at half size and blend only the 4 border strips
(`src/services/timeline/frame.ts`). Everything: **71 s → 20 s**.

**Cause 2 (100% wait):** the progress bar counted to the original length
(24.9 s) but the export is 39 s (slowed parts + freeze). **Fix:** count to
the real output length (`renderProject.ts`, `runFrames`).

---

## 4. Music appeared twice in new videos (Dec 2026)

**Symptom:** music saved at 20%, later at 25% → new videos got **two** music
lines (later 2 logos and 5 music).

**Evidence:** no log needed – the saved list in ⚙ Settings → MY DEFAULTS
showed several copies.

**Cause:** every "Set default" press **added** a new item; nothing replaced
the old one.

**Fix:** keep only **one of each kind** (newest wins), and clean old
duplicates automatically when the defaults are read
(`onePerKind()` in `src/services/timeline/myDefaults.ts`, with tests).

---

## The steps used every time

1. **Symptom** – exactly what goes wrong, and when.
2. **Reproduce** – make it happen again (same video / project).
3. **Evidence** – logs, screenshots, the project's saved settings.
4. **Cause** – the real reason, not a guess.
5. **Fix** – the smallest change that removes the cause.
6. **Check** – test the same case again (PC + phone).
7. **Prevent** – a test or safety check so it doesn't come back.
