# Narrated demo of the improved method

`frontend/e2e/demo-voice.spec.ts` records the product (no sign-up / pricing parts) with burned-in
subtitles; `tts.py` voices the subtitles; `mux.py` mixes the voice into the video.

Needs the same servers as the other demos (DB + backend :3000 + frontend :5173) and
`pip install edge-tts truststore imageio-ffmpeg`.

```
cd frontend
set DEMO_DRY=1 && npx playwright test -c playwright.voice.config.ts   # 1. collect the texts (fast)
python e2e/demo-voice/tts.py                                           # 2. synthesise (DEMO_VOICE=uk-UA-OstapNeural)
npx playwright test -c playwright.voice.config.ts                      # 3. record; each phrase lasts as long as its audio
python e2e/demo-voice/mux.py                                           # 4. out/AnchorProof_demo_ozvuchka.mp4
```

The narration texts are sent to Microsoft's speech service by `edge-tts`; nothing else is.
Generated files (audio, out, texts/durations/timeline json) are git-ignored.
