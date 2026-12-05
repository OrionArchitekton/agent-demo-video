---
name: demo-video
description: Use when the user wants a narrated, captioned demo video of a web app, a product walkthrough recording, or a launch or hackathon demo MP4, made headlessly from a script and a running app.
---

# Demo video with agent-demo-video

agent-demo-video turns a `DEMO_SCRIPT.md` and a running web app into a narrated, captioned MP4.
Narration is generated first and paces the recording and the captions, so all three stay in sync.
Everything runs headless from a config file.

## Prerequisites

Check these before the first render and tell the user what is missing:

- Node 18 or newer (`node --version`). Motion cards need Node 22.12 or newer.
- ffmpeg 5.1 or newer and ffprobe on `PATH` (`ffmpeg -version`).
- The capture browser, installed once with the Playwright build this CLI uses:
  `npx -y -p agent-demo-video@0.3.0 playwright install chromium`. If a render later says the
  browser executable is missing (for example after the npx cache was cleared), run it again.
- The app to record is running and reachable, or is a local folder of HTML files.

Run the CLI pinned to this plugin's version, from the directory that holds the config:

```bash
npx -y agent-demo-video@0.3.0 demo.config.json
```

## Workflow

Follow this order. Each step is cheap compared with the one after it.

1. **Write the script and config.** Read the app first (routes, the elements the demo will touch)
   and pick stable selectors: ids, `data-testid` attributes, labels. Keep each shot's narration to
   one or two plain sentences; the narration length sets the shot length. Every pass runs each
   action against the app for real, so point the demo at a test account or sandbox data, and only
   script clicks and typing that are safe to repeat (no real sends, payments or deletions).
2. **Preflight.** Unless it is turned off (`preflight: false` or `--no-preflight`), every render
   starts with a fail-closed selector gate: each action's selector is checked against the app
   before anything is generated. `click`, `type`, `scroll` and
   `highlight` selectors must match exactly one element; `hover` may match several. Some selectors
   can only be reported, not proven: shots with `target: live`, selectors that follow an earlier
   `click`, `type` or `hover` in the same shot (the gate runs no actions), and pages that had not
   settled. If the silent pass stops here, fix the selectors it names. Never pass
   `--no-preflight` to get past a failure.
3. **Silent pass.** `FAKE_TTS=1 npx -y agent-demo-video@0.3.0 demo.config.json` renders the whole
   video with silent narration of estimated length. It spends no narration, but it still runs every
   action against the app. The estimate is not a length bound: real narration has come in up to a
   quarter shorter and up to 40% longer per shot, depending on the voice and the script. Keep the
   silent pass under about 75% of `maxDurationSec` as a margin, not a guarantee: each shot runs for
   the longer of its clip and its narration, so short shots never make up for long ones. Do not
   size prebaked clips to a presumed longer narration: narration that comes in short leaves the
   extra as dead air. Below, `<out>` is the run's output directory: the config's `out` (default
   `out`), or the `--out` directory if you passed one.
4. **Review.** Open `<out>/render-report.json` and read `preflight.unverifiedShotIds`: those shots
   were reported rather than proven, so check them by eye in the silent video before paying for
   narration. Extract the first frame (`ffmpeg -y -i <out>/final.mp4 -frames:v 1 <out>/frame0.png`)
   and dispatch the `agent-demo-video:render-reviewer` agent from this plugin with
   `<out>/contact-sheet.png`, `<out>/frame0.png`, `<out>/render-report.json` (it maps contact-sheet
   tiles to shots), the script and a one-line brief. Fix every BLOCKING flag and repeat the silent
   pass before going on. If the reviewer lists the first frame under UNCHECKED, extract it and
   review again; do not go on without it.
5. **Narrated render.** Copy the config to `demo.final.json` and set its `out` to a directory that
   does not exist yet (for example `out-final-1`, a new name for each narrated run). Run
   `npx -y agent-demo-video@0.3.0 demo.final.json` without `FAKE_TTS`, with the voice the user
   chose (below). Keep `demo.config.json` for silent passes, so a silent pass never writes over a
   narrated video and a failed narrated run never leaves a silent `final.mp4` looking finished.
6. **Read the report.** Open `<out>/render-report.json` from the narrated run. Check
   `transcriptCheck` (always present; when it ran, it lists the phrases the narration did not say,
   and `ran: false` carries a reason when no aligner ran), `hook`, and that `ttsMode` is `real`,
   not `fake`. If the run failed or the report is missing, nothing in that directory is a
   deliverable. Look at `<out>/contact-sheet.png` once more, then give the user the path to
   `<out>/final.mp4`.

## Script format

Each shot is a `### SHOT <id>` heading followed by key-value lines and actions:

```markdown
### SHOT intro
- target: dashboard
- narration: This is the dashboard. Every active workflow, at a glance.
- action: goto url="/"
- action: highlight selector="#workflows"
- action: wait ms=800

### SHOT open-workflow
- target: dashboard
- narration: Click a workflow to open it in the editor.
- action: goto url="/"
- action: click selector="[data-testid=workflow-card-1]"
- action: wait ms=1200
```

Each shot starts in a fresh browser, so every dashboard shot needs its own `goto` first.

Actions: `goto url`, `click selector`, `type selector text`, `hover selector`,
`highlight selector`, `scroll selector` (or `scroll y`, a pixel offset), `chapter label`, `wait ms`. `goto` URLs are relative to
`dashboardBaseUrl`. Full reference:
https://github.com/OrionArchitekton/agent-demo-video/blob/master/docs/guide/script-format.md

## Config

```json
{
  "script": "./DEMO_SCRIPT.md",
  "dashboardBaseUrl": "http://localhost:3000",
  "out": "out",
  "brand": { "title": "My App", "subtitle": "What it does, in one line", "url": "myapp.example" }
}
```

Options worth knowing:

- `"platform": "shorts"` renders a 9:16 video. Give Shorts a `brand.hook` (1 to 60 characters): it
  is large text on the first frame.
- `maxDurationSec` (default 300) fails the render if the video runs longer.
- `brand.motion: true` animates the title and end cards. It needs Node 22.12 or newer and
  HyperFrames installed alongside the CLI, for example
  `npx -y -p agent-demo-video@0.3.0 -p hyperframes@0.8.155 demo-video demo.config.json`.
- Shots behind a login use `target: live` and need `capture.auth.loginUrl` and
  `capture.auth.loggedInSelector` in the config. Live capture refuses to run without the selector
  unless the user deliberately sets `capture.auth.allowUnguardedLiveCapture`; never add that flag
  yourself. The default login
  mode waits for a person to press Enter, so the user runs
  `npx -y agent-demo-video@0.3.0 login demo.config.json` in their own terminal, not Claude.

Full reference:
https://github.com/OrionArchitekton/agent-demo-video/blob/master/docs/guide/config.md

## Voice

Ask the user which voice to use before the narrated render:

- **ElevenLabs.** Set `ELEVENLABS_API_KEY` in the environment. Without a key the run stops rather
  than shipping a silent video. Never write the key into a file or print it.
- **Their own text-to-speech.** Any program they can run from a shell:

  ```json
  "voice": {
    "provider": "command",
    "command": ["my-tts", "--text-file", "{text}", "--out", "{out}"]
  }
  ```

  `{text}` is a file holding the shot's narration and `{out}` is where the program writes audio.
  Add an `aligner` for word-timed captions and the transcript check:
  https://github.com/OrionArchitekton/agent-demo-video/blob/master/docs/guide/voice.md
- **Silent.** `FAKE_TTS=1`, for drafts only.

## Rules

- Never commit or print API keys or login profiles. The login profile lives outside the project.
- Fix a failing selector; never skip the preflight gate. Never write `preflight: false` or
  `capture.auth.allowUnguardedLiveCapture` into a config yourself; those are the user's choices.
- Do not run the narrated render until the reviewer's BLOCKING flags are fixed.
