"""Mixes the narration clips into the recorded video at the moments listed in timeline.json.
Output: out/AnchorProof_demo_ozvuchka.mp4 (H.264 + AAC, plays everywhere).
Usage: python mux.py [offset_ms]   (offset: shift of the audio relative to the video, default 0)
"""
import json, os, subprocess, sys
import imageio_ffmpeg

HERE = os.path.dirname(os.path.abspath(__file__))
FF = imageio_ffmpeg.get_ffmpeg_exe()
offset = int(sys.argv[1]) if len(sys.argv) > 1 else 0
SUFFIX = os.environ.get("DEMO_NAME", "")

tl = json.load(open(os.path.join(HERE, f"timeline{SUFFIX}.json"), encoding="utf-8"))
items = tl["items"]
out = os.path.join(HERE, "out", f"AnchorProof_demo_ozvuchka{SUFFIX}.mp4")

cmd = [FF, "-y", "-i", tl["video"]]
for it in items:
    cmd += ["-i", os.path.join(HERE, "audio", it["id"] + ".mp3")]
parts, labels = [], []
for n, it in enumerate(items, start=1):
    ms = max(0, it["startMs"] + offset)
    parts.append(f"[{n}:a]adelay={ms}|{ms},aresample=44100[a{n}]")
    labels.append(f"[a{n}]")
parts.append("".join(labels) + f"amix=inputs={len(items)}:normalize=0:dropout_transition=0,volume=1.6[aout]")
cmd += ["-filter_complex", ";".join(parts), "-map", "0:v", "-map", "[aout]",
        "-c:v", "libx264", "-preset", "medium", "-crf", "24", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "128k", "-shortest", out]
subprocess.run(cmd, check=True)
print("written", out)
