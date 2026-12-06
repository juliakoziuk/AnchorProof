"""Synthesises every narration text from texts.json into audio/<id>.mp3 and writes durations.json.

Voice: Microsoft Edge neural voice uk-UA-PolinaNeural via the edge-tts package (the texts are sent to
Microsoft's speech service; they contain only the narration, nothing else). Uses the Windows
certificate store (truststore) so a TLS-inspecting proxy does not break the connection.
  pip install edge-tts truststore imageio-ffmpeg
"""
import asyncio, json, os, re, subprocess, sys
import truststore
truststore.inject_into_ssl()
import edge_tts
import imageio_ffmpeg

HERE = os.path.dirname(os.path.abspath(__file__))
VOICE = os.environ.get("DEMO_VOICE", "uk-UA-PolinaNeural")
RATE = os.environ.get("DEMO_RATE", "-4%")
FF = imageio_ffmpeg.get_ffmpeg_exe()
SUFFIX = os.environ.get("DEMO_NAME", "")  # "" = the method demo, "mydocs" = the own-documents demo


def duration_ms(path):
    out = subprocess.run([FF, "-i", path], capture_output=True, text=True).stderr
    m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", out)
    h, mi, s = int(m.group(1)), int(m.group(2)), float(m.group(3))
    return int((h * 3600 + mi * 60 + s) * 1000)


async def main():
    items = json.load(open(os.path.join(HERE, f"texts{SUFFIX}.json"), encoding="utf-8"))
    os.makedirs(os.path.join(HERE, "audio"), exist_ok=True)
    durations = {}
    dpath = os.path.join(HERE, "durations.json")
    if os.path.exists(dpath):
        durations = json.load(open(dpath, encoding="utf-8"))
    for it in items:
        f = os.path.join(HERE, "audio", it["id"] + ".mp3")
        if not os.path.exists(f) or it["id"] not in durations:
            await edge_tts.Communicate(it["text"], VOICE, rate=RATE).save(f)
            durations[it["id"]] = duration_ms(f)
            print(f'{it["id"]} {durations[it["id"]]/1000:.1f}s  {it["text"][:60]}')
    json.dump(durations, open(dpath, "w", encoding="utf-8"))
    print("total narration", sum(durations[i["id"]] for i in items) / 1000, "s")


asyncio.run(main())
