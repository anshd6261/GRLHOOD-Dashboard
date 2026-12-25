#!/usr/bin/env python3
"""Watch a video: download (yt-dlp), sharp frames at every cut and in between (ffmpeg),
timed words (faster-whisper), reel details. Based on ootto-watch (MIT, see ../LICENSE)."""
import argparse, json, re, shutil, subprocess, sys, time
from pathlib import Path


def run(cmd):
    return subprocess.run(cmd, capture_output=True, text=True)


def download(url, out):
    if Path(url).is_file():
        return Path(url), {}
    keep = out / "download.json"  # a reel already here is not fetched again: Instagram limits repeats
    old = json.loads(keep.read_text()) if keep.exists() else {}
    if old.get("url") == url and (out / old["file"]).exists():
        return out / old["file"], old["info"]
    for p in out.glob("video.*"):
        p.unlink()
    r = run([sys.executable, "-m", "yt_dlp", "--no-playlist", "--no-progress",
             "-f", "bv*[width<=1080]+ba/bv*[height<=1080]+ba/b", "-S", "res,br",
             "--merge-output-format", "mp4", "--write-info-json",
             "-o", str(out / "video.%(ext)s"), "--", url])
    vid = next((p for p in out.glob("video.*") if p.suffix in (".mp4", ".mkv", ".webm", ".mov")), None)
    if not vid:
        raise RuntimeError("download failed: " + (r.stderr.strip().splitlines() or ["no video found"])[-1][:300])
    f = out / "video.info.json"
    d = json.loads(f.read_text()) if f.exists() else {}
    if f.exists():
        f.unlink()
    info = {k: d.get(k) for k in ("webpage_url", "uploader", "channel", "upload_date", "description",
                                  "like_count", "comment_count", "view_count")}
    keep.write_text(json.dumps({"url": url, "file": vid.name, "info": info}, ensure_ascii=False))
    return vid, info


def probe(vid):
    d = json.loads(run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(vid)]).stdout or "{}")
    v = next((s for s in d.get("streams", []) if s.get("codec_type") == "video"), None)
    if not v:
        raise RuntimeError("no video picture in this file")
    return (float(d["format"].get("duration") or 0), v["width"], v["height"],
            any(s.get("codec_type") == "audio" for s in d["streams"]))


def pick_times(vid, dur, every, cap):
    e = run(["ffmpeg", "-hide_banner", "-i", str(vid), "-vf", "select='gt(scene,0.27)',showinfo", "-an", "-f", "null", "-"]).stderr
    cuts = [float(x) for x in re.findall(r"pts_time:([\d.]+)", e)]
    step = every or (0.5 if dur <= 20 else 1.0 if dur <= 60 else dur / 50)
    want = [(round(c + 0.05, 2), True) for c in cuts if c + 0.05 < dur]
    t = 0.0
    while t < dur - 0.05:
        if all(abs(t - w) > step * 0.35 for w, _ in want):
            want.append((round(t, 2), False))
        t += step
    want.append((round(max(0, dur - 0.15), 2), False))
    want = sorted(dict(sorted(want)).items())
    if len(want) > cap:  # thin out evenly, always keeping the first and last frame
        print(f"  {len(want)} frames wanted, keeping {cap} (raise --max-frames for all)")
        want = [want[round(i * (len(want) - 1) / (cap - 1))] for i in range(cap)]
    return want, cuts


def sheets(files, out, wide):
    from PIL import Image, ImageDraw, ImageFont
    cols, rows, w = (3, 2, 640) if wide else (5, 2, 420)
    font = ImageFont.load_default(26)
    for old in out.glob("sheet-*.jpg"):
        old.unlink()
    for n in range(0, len(files), cols * rows):
        part = files[n:n + cols * rows]
        ims = [Image.open(p).convert("RGB") for p, _, _ in part]
        ims = [i.resize((w, round(w * i.height / i.width)), Image.LANCZOS) for i in ims]
        h = ims[0].height + 40
        s = Image.new("RGB", (cols * (w + 8), ((len(ims) - 1) // cols + 1) * h), "white")
        d = ImageDraw.Draw(s)
        for k, (im, (_, t, cut)) in enumerate(zip(ims, part)):
            x, y = (k % cols) * (w + 8), (k // cols) * h
            d.text((x + 4, y + 4), f"{t:.2f}s" + ("  CUT" if cut else ""), fill="#d00000" if cut else "black", font=font)
            s.paste(im, (x, y + 36))
        s.save(out / f"sheet-{n // (cols * rows) + 1:02d}.jpg", quality=90)


def speech(vid, model, lang):
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        return "(speech not read: pip install faster-whisper)"
    import numpy as np
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", str(vid), "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"],
                         capture_output=True).stdout
    try:  # ffmpeg reads the sound, so the library's own (version-sensitive) reader is not used
        segs, info = WhisperModel(model, device="cpu", compute_type="int8").transcribe(
            np.frombuffer(raw, np.int16).astype(np.float32) / 32768, language=lang, vad_filter=True)
        lines = [f"[{s.start:6.2f} - {s.end:6.2f}] {s.text.strip()}" for s in segs]
    except Exception as e:
        return f"(speech not read: {e})"
    return f"language: {info.language} ({info.language_probability:.0%})\n" + ("\n".join(lines) or "(no speech found)")


def watch(url, out, a):
    out.mkdir(parents=True, exist_ok=True)
    vid, info = download(url, out)
    dur, w, h, audio = probe(vid)
    times, cuts = pick_times(vid, dur, a.every, a.max_frames)
    fd = out / "frames"
    shutil.rmtree(fd, ignore_errors=True)
    fd.mkdir()
    files = []
    for i, (t, cut) in enumerate(times):
        p = fd / f"{i:03d}_{t:07.2f}s{'_cut' if cut else ''}.jpg"
        run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-ss", str(t), "-i", str(vid), "-frames:v", "1", "-q:v", "2", str(p)])
        if p.exists():
            files.append((p, t, cut))
    if not files:
        raise RuntimeError("no frames could be read")
    sheets(files, out, w > h)
    text = "(no sound track)" if not audio else "(skipped)" if a.no_speech else speech(vid, a.model, a.lang)
    (out / "transcript.txt").write_text(text + "\n", encoding="utf-8")
    info.update(source=url, seconds=round(dur, 2), size=f"{w}x{h}", frames=len(files), cuts=[round(c, 2) for c in cuts])
    (out / "info.json").write_text(json.dumps(info, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"ok {out}: {dur:.1f}s, {w}x{h}, {len(files)} frames, {len(cuts)} cuts, {len(list(out.glob('sheet-*.jpg')))} sheets")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("urls", nargs="+")
    p.add_argument("--out", required=True)
    p.add_argument("--every", type=float, default=0)
    p.add_argument("--max-frames", type=int, default=60)
    p.add_argument("--lang")
    p.add_argument("--model", default="small")
    p.add_argument("--no-speech", action="store_true")
    a = p.parse_args()
    a.max_frames = max(2, a.max_frames)
    base, bad = Path(a.out).resolve(), 0
    for i, u in enumerate(a.urls, 1):
        if i > 1 and not Path(u).is_file():
            time.sleep(5)  # one at a time, with a pause
        try:
            watch(u, base if len(a.urls) == 1 else base / f"v{i:02d}", a)
        except Exception as e:
            bad += 1
            print(f"FAILED {u}: {e}")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
