# Motion cards

Set `brand.motion: true` to render the title and end cards as short animated HTML clips with
[HyperFrames](https://github.com/heygen-com/hyperframes) instead of static ffmpeg text. It is opt-in: static cards stay the default, and a config
without `motion` behaves exactly as before.

```json
"brand": { "title": "WorkCue", "hook": "Your standup, written for you", "url": "workcue.app", "motion": true }
```

- **Install.** HyperFrames is an optional peer dependency: it is not installed with
  agent-demo-video, so installs that never use motion cards keep the two-dependency footprint.
  To use motion cards, install exactly version 0.8.155 wherever agent-demo-video itself is
  installed. 0.8.155 is the version for the published agent-demo-video 0.3.0; if you build
  from this repository's master branch, use hyperframes@0.9.27 instead (the requirements check
  below follows the same split). The next release moves these commands to 0.9.27 and declares
  HyperFrames as an optional peer of any version rather than one exact version, so having another
  HyperFrames installed no longer blocks an install that never turns motion cards on; the
  requirements check still insists on the exact version when they are on. The CLI looks for
  HyperFrames next to its own files, not in your project:

  ```bash
  # npx: put both packages in the same temporary install
  npx -y -p agent-demo-video@0.3.0 -p hyperframes@0.8.155 demo-video demo.config.json
  # a project install: install both in that project
  npm install agent-demo-video@0.3.0 hyperframes@0.8.155
  # a global install: install both globally
  npm install -g agent-demo-video@0.3.0 hyperframes@0.8.155
  ```

  Motion cards need Node 22.12 or newer; the tool itself still runs on Node 18 when motion is off.
  The first render may download a headless Chrome.
- **Requirements check.** Before any browser, voice or capture work, the run checks that HyperFrames
  is installed at exactly 0.8.155, that Node is 22.12 or newer, and that the cards can be built
  (an even, positive canvas size, a whole-number frame rate, cards up to 60 s). If anything is
  wrong the run stops and the message says how to fix it.
- **Title card.** With a hook, the hook is fully visible from the first frame and only settles
  slightly; the accent bar draws on, then the product name and subtitle reveal. Without a hook, the
  product name is visible from the first frame and settles.
- **End card.** The title fades in, then the URL reveals in the accent color.
- **Short cards.** Animations scale down on short cards so every reveal finishes before the fade.
- **Fonts.** Motion cards use the same font family as static cards and captions
  (`theme.captionFont`), through a local font face, so no web fonts are fetched. The hook and the
  large titles are drawn bold.
- **Rendering.** HyperFrames runs its own headless browser, which it may need to download on a
  clean machine the first time it renders. Node 22.12+ and ffmpeg are required. HyperFrames
  telemetry, update checks and auto-install are turned off for these renders. On a timeout or an
  interrupt, HyperFrames is asked to shut down its browser and encoder before it is killed.
  HyperFrames 0.9.27 also lets one render per user account run at a time; motion cards turn that
  lock off (`HYPERFRAMES_RENDER_LOCK=off`) unless you set the variable yourself, because the cards
  of one run already render one after another and a wait behind another job would count against a
  card's timeout. If you run several demo-video renders at once under one account, set
  `HYPERFRAMES_RENDER_LOCK=on` so they take turns instead of starving each other.
- **Failures.** A missing or different HyperFrames version, an old Node, card settings motion cards
  do not support, or a render that fails or logs an error stops the run and leaves no partial card.
  There is no silent fallback to static cards.
- **Report.** The run report records `motionCards: { renderer: "hyperframes", version }`.
- **Text.** Card text is always rendered as literal text, never as markup.

Back to the [README](../../README.md).
