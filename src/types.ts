import { z } from "zod";
import { PLATFORMS } from "./platforms";

// Values spliced into ffmpeg filtergraphs are validated at the boundary: hex
// colors and font names may not carry filtergraph metacharacters.
const hexColor = () => z.string().regex(/^#[0-9a-fA-F]{6}$/, "expected #rrggbb");
const fontName = () => z.string().regex(/^[A-Za-z0-9 ._-]+$/, "font name may contain letters, digits, spaces, . _ -");
// Canvas/viewport dimensions feed libx264 with yuv420p chroma subsampling,
// which requires even width and height; reject odd values at parse instead of
// surfacing a cryptic encoder failure mid-render, after TTS has been paid for.
const evenDim = () => z.number().int().positive().multipleOf(2, "dimension must be even (libx264 yuv420p)");

export const ActionSchema = z.object({
  kind: z.enum(["goto", "click", "type", "wait", "hover", "highlight", "chapter", "scroll"]),
  selector: z.string().optional(),
  text: z.string().optional(),
  url: z.string().optional(),
  ms: z.number().optional(),
  label: z.string().optional(),
  /** scroll: absolute vertical target in px (used when no selector is given). */
  y: z.number().optional(),
});
export type Action = z.infer<typeof ActionSchema>;

export const ShotSchema = z.object({
  // The id is embedded in on-disk artifact names (shot_<id>.mp4, frames_<id>/,
  // events_<id>.json): restrict to filename-safe characters so it can never
  // traverse out of the output directory.
  id: z
    .string()
    .regex(/^[A-Za-z0-9._-]+$/, "shot id must be filename-safe (letters, digits, . _ -)")
    .refine((id) => !id.startsWith("__"), 'shot ids starting with "__" are reserved for pipeline segments (brand cards)'),
  // "live" drives an authenticated SaaS app via a saved Playwright persistent-context
  // profile (see capture.auth). Manifest syntax is identical to "dashboard".
  target: z.enum(["dashboard", "uipath", "terminal", "prebaked", "live"]),
  narration: z.string(),
  actions: z.array(ActionSchema).default([]),
  url: z.string().optional(),
  clip: z.string().optional(),
  /** This segment is ALREADY a finished composition (e.g. a motion-graphic card
   *  rendered elsewhere), so the pipeline must not re-treat it: no window frame,
   *  no segment fade-in. It carries its own framing and its own in-motion.
   *  Without this, a full-bleed title card is shrunk to theme.frame.scale inside
   *  a shadowed window it was never designed for. */
  fullBleed: z.boolean().optional(),
});
export type Shot = z.infer<typeof ShotSchema>;

export const ManifestSchema = z
  .object({ shots: z.array(ShotSchema).min(1) })
  .refine((m) => new Set(m.shots.map((s) => s.id)).size === m.shots.length, {
    message: "duplicate shot id: every shot writes shot_<id>.mp4 / frames_<id>/ / events_<id>.json, so ids must be unique",
  });
export type Manifest = z.infer<typeof ManifestSchema>;

export const DEFAULT_VOICE_TIMEOUT_SEC = 600;

export const DemoConfigSchema = z.object({
  script: z.string(),
  dashboardBaseUrl: z.string(),
  out: z.string().default("out"),
  // Distribution preset (specs/shorts-platform-profile-spec.md): picks the
  // OUTPUT CANVAS default and the capture-viewport default. Explicit
  // resolution / capture.viewport always win over the preset.
  platform: z.enum(["landscape", "shorts"]).default("landscape"),
  // The output canvas. Absent -> the platform preset's canvas (landscape
  // 1920x1080, shorts 1080x1920), filled by the transform below so every
  // consumer still sees a concrete resolution.
  resolution: z.object({ width: evenDim(), height: evenDim() }).strict().optional(),
  fps: z.number().default(30),
  voice: z.object({
    // specs/command-tts-provider-spec.md: "elevenlabs" (hosted, default) or
    // "command" (an operator-supplied program run once per shot, no shell).
    // Absent = hosted provider / 600 s (DEFAULT_VOICE_TIMEOUT_SEC); kept out of
    // the parsed object so archived render reports still match their configs.
    provider: z.enum(["elevenlabs", "command"]).optional(),
    // argv template; {text} = path of a file holding the shot's narration,
    // {out} = audio path the program must write.
    command: z.array(z.string().min(1)).min(1).optional(),
    // argv template; {audio} = finished narration, {text} = narration file,
    // {out} = JSON path for [{word,start,end}] the program must write.
    aligner: z.array(z.string().min(1)).min(1).optional(),
    // Per call; capped so timeoutSec * 1000 stays within Node's 2^31 - 1 ms timer limit.
    timeoutSec: z.number().positive().max(2147483, "voice.timeoutSec must be at most 2147483 (the Node timer limit)").optional(),
    voiceId: z.string().default("21m00Tcm4TlvDq8ikWAM"),
    // Quality tier by default (production-polish S6): flash is the latency
    // tier and audibly flatter for narration. Explicit config still wins.
    modelId: z.string().default("eleven_multilingual_v2"),
    seed: z.number().default(42),
    stability: z.number().default(0.5),
    similarity: z.number().default(0.75),
  }).strict().superRefine((v, ctx) => {
    const need = (field: "command" | "aligner", argv: string[] | undefined, holders: string[]) => {
      if (!argv) return;
      for (const h of holders) {
        if (!argv.some((a) => a.includes(h))) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message: `voice.${field} must contain the ${h} placeholder` });
        }
      }
    };
    if (v.provider === "command" && !v.command) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["command"], message: 'voice.provider "command" needs voice.command (an argument list using {text} and {out})' });
    }
    if (v.provider !== "command") for (const f of ["command", "aligner"] as const) if (v[f]) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [f], message: `voice.${f} is only used with voice.provider "command"` });
    need("command", v.command, ["{text}", "{out}"]);
    need("aligner", v.aligner, ["{audio}", "{text}", "{out}"]);
  }).default({}),
  theme: z.object({
    captionFont: fontName().default("Arial"),
    captionSize: z.number().default(24),
    cursor: z.boolean().default(true),
    captionBox: z.boolean().default(true),
    captionMarginV: z.number().default(20),
    // Fade-in at the start of every segment after the first (soft transition
    // instead of a hard cut). 0 disables. Never alters segment durations.
    fadeInMs: z.number().default(250),
    // Caption mode (production-polish S3): "wordpop" renders word-by-word ASS
    // captions synced to TTS alignment; "block" is the legacy SRT burn.
    captions: z.enum(["wordpop", "block"]).default("wordpop"),
    // Accent color for the actively-spoken word in wordpop mode.
    captionAccent: hexColor().default("#3fb950"),
    // Scene framing (production-polish S1): the capture floats as a rounded,
    // shadowed window on a gradient backdrop. Disable to restore full-bleed.
    frame: z.object({
      enabled: z.boolean().default(true),
      scale: z.number().min(0.5).max(1).default(0.86),
      radius: z.number().min(0).default(24),
      backdropTop: hexColor().default("#101418"),
      backdropBottom: hexColor().default("#1d2733"),
      shadow: z.boolean().default(true),
    }).strict().default({}),
    // Native screencast action annotations (animated cursor between actions,
    // interacted-element highlight, action title). Active only under the
    // screencast engine; suppresses the legacy overlay cursor (see cursorMode).
    annotations: z.object({
      enabled: z.boolean().default(true),
      durationMs: z.number().default(500),
      fontSize: z.number().default(24),
      position: z.enum(["top-left", "top", "top-right", "bottom-left", "bottom", "bottom-right"]).default("top-right"),
    }).strict().default({}),
  }).strict().default({}),
  // Hard length ceiling for the finished video, in seconds. Declarable because
  // events ship against caps shorter than the default (2:00 and 3:00 are both
  // common). Enforced by the same parity check that enforces the default.
  // A keyless FAKE_TTS rehearsal reaches this check, but it is an ESTIMATE, not
  // a guarantee: fake narration length is words * 0.38 (~158 wpm) and capture
  // dwells to that estimate, so the rehearsal measures the estimate rather than
  // real narration. Real narration misses the estimate in BOTH directions, and
  // by how much depends on the voice and the script: across 25 shots of one
  // eleven_multilingual_v2 episode, real/estimate ran 0.75x to 1.19x per shot
  // (18 shorter, 0.93x over the whole episode); a 24-shot sample in issue #15
  // ran 0.81x to 1.40x (8 shorter). Treat the estimate as a rehearsal aid, not
  // a length bound. Budgeting the rehearsal to roughly 75% of a hard cap is a
  // heuristic margin, not a guarantee: each shot runs for the longer of its
  // clip and its narration, so shots that come in short never offset shots
  // that run long, and a real run can still exceed the cap after narration is
  // paid for. Do not size prebaked clips or pads to a presumed ceiling either:
  // narration that comes in short leaves the extra as dead air. The check
  // still fires post-render either way.
  maxDurationSec: z.number().positive().default(300),
  // Pre-flight selector gate (specs/preflight-selector-gate-spec.md). Resolves
  // every declared selector against the page its own shot opens BEFORE any
  // narration is synthesized, and fails the run unless each matches exactly one
  // element. Fail-closed by default: a selector mistake otherwise surfaces
  // mid-render, after TTS has already been paid for, as a raw Playwright
  // locator error that names neither the shot nor the selector. Set false (or
  // pass --no-preflight) to decline; declining is reported, never silent.
  preflight: z.boolean().default(true),
  // How long the gate waits for a selector that is absent at first count before
  // concluding anything. Defaults to the render's OWN selector budget
  // (SELECTOR_TIMEOUT_MS), because a gate that waits less has strictly weaker
  // evidence than the render: an element arriving at 5s would be blocked here
  // and rendered fine there. Lower it to make the gate faster and it stops
  // BLOCKING on absence, reporting it at INFO instead.
  preflightWaitMs: z.number().min(0).default(30_000),
  // Directory scanned for prebaked clips. A BARE clip filename resolves inside
  // it; a clip path that carries its own directory resolves against the config
  // file's directory. Relative clipsDir resolves against the config dir too.
  clipsDir: z.string().default("clips/prebaked"),
  // Optional visual substitution; absent preserves existing config identities.
  optionalIntro: z.object({
    asset: z.string().min(1).optional(),
    receipt: z.string().min(1).optional(),
    renderer: z.array(z.string().min(1)).min(1).optional(),
    durationSec: z.number().min(3).max(4).default(4),
    timeoutSec: z.number().min(1).max(3600).default(1800),
  }).strict().superRefine((v, ctx) => {
    if (v.asset && v.renderer) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "choose an asset or a renderer" });
    if (v.receipt && !v.asset) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "receipt requires an asset" });
    if (v.renderer) for (const h of ["{source}", "{out}", "{receipt}"]) {
      if (!v.renderer.some((a) => a.includes(h))) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `renderer needs ${h}` });
    }
  }).optional(),
  lookCheck: z.object({
    command: z.array(z.string().min(1)).min(1),
    timeoutSec: z.number().min(1).max(3600).default(120),
  }).strict().superRefine((v, ctx) => {
    for (const h of ["{video}", "{start}", "{duration}", "{profile}"]) {
      if (!v.command.some((a) => a.includes(h))) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `look checker needs ${h}` });
    }
  }).optional(),
  // Absolute directory of the config file. SET BY loadConfig, not authored by
  // hand — it is what makes prebaked clip resolution independent of the process
  // CWD. Machine-local, so it is excluded from the provenance config hash the
  // same way capture.auth.profileDir is. Absent when a DemoConfig is built
  // programmatically rather than loaded from disk; resolution then falls back
  // to the CWD, which is the pre-existing behaviour.
  configDir: z.string().optional(),
  // Sound design (production-polish S2): synthesized ambient bed auto-ducked
  // under narration, soft ticks on recorded clicks, quiet sweeps at segment
  // boundaries. musicPath swaps the synthesized bed for an operator file.
  audio: z.object({
    soundDesign: z.boolean().default(true),
    bedDb: z.number().max(0).default(-28),
    ticks: z.boolean().default(true),
    sweeps: z.boolean().default(true),
    musicPath: z.string().optional(),
  }).strict().default({}),
  // Camera motion. Zoom-on-action eases the frame toward each interacted
  // element and back (screencast engine only); never changes segment duration.
  motion: z.object({
    zoomOnAction: z.boolean().default(true),
    zoomLevel: z.number().min(1).max(3).default(1.35),
    zoomInMs: z.number().min(0).default(600),
    zoomHoldMs: z.number().min(0).default(900),
    zoomOutMs: z.number().min(0).default(600),
    // Living camera (production-polish S4): continuous camera at a gentle
    // base zoom with slow drift, traveling between action targets instead of
    // resetting to wide. false restores the per-event zoom windows.
    livingCamera: z.boolean().default(true),
    baseZoom: z.number().min(1).max(1.5).default(1.08),
    driftAmp: z.number().min(0).max(0.05).default(0.012),
    driftPeriodSec: z.number().min(2).default(11),
    // Click-driven shot plan (specs/zoom-shot-planner-spec.md). Deliberately
    // optional with no default: a default would add a key to every parsed config
    // and change the config digest of existing renders.
    shotPlanner: z.boolean().optional(),
  }).strict().default({})
    .refine((m) => m.baseZoom - m.driftAmp >= 1, { message: "baseZoom - driftAmp must stay >= 1 (drift may never zoom out past full frame)" }),
  // Auth-walled SaaS live capture (target: "live"). The whole section is optional so
  // existing dashboard/prebaked configs validate unchanged. `auth` is only required
  // when a manifest contains a "live" shot. The profile holds session cookies/tokens
  // AT REST, so profileDir is resolved to an absolute, outside-the-repo path in
  // loadConfig (default ~/.cache/agent-demo-video) — never committed.
  capture: z.object({
    // Capture engine. "screencast" (default) assembles CDP JPEG frames with
    // per-frame timestamps into H.264 directly (crisp text, deterministic
    // timing). "recordvideo" is the legacy Playwright recordVideo path
    // (VP8 webm intermediate), kept as an explicit escape hatch. A screencast
    // failure is an error, never a silent fallback to the other engine.
    engine: z.enum(["screencast", "recordvideo"]).default("screencast"),
    // Browser/capture geometry override. Absent -> the platform preset's
    // viewport (shorts captures at a 16:9 desktop viewport while rendering a
    // 9:16 canvas); landscape follows the canvas. Resolved via
    // captureViewport() in platforms.ts, not stored here.
    viewport: z.object({ width: evenDim(), height: evenDim() }).strict().optional(),
    // JPEG quality (1-100) for screencast frames before H.264 encode.
    screencastQuality: z.number().min(1).max(100).default(90),
    // Budget for the post-navigation readiness settle (fonts ready, visible
    // images decoded). Fails OPEN: exceeding it warns and records anyway.
    // 0 disables the probe.
    settleMs: z.number().min(0).default(500),
    auth: z.object({
      profileDir: z.string().optional(),
      loginUrl: z.string(),
      loggedInSelector: z.string().optional(),
      // operator: human presses Enter (authoritative). selector: wait for loggedInSelector.
      // auto: accept loggedInSelector with a settle delay. Default operator (robust for
      // apps we don't own; absorbs MFA/SSO with no special code).
      confirmMode: z.enum(["operator", "selector", "auto"]).default("operator"),
      loginTimeoutMs: z.number().default(120000),
      // Login is headed by default (a human logs in). Tests/unattended selector flows
      // can force headless.
      headlessLogin: z.boolean().default(false),
      // A live shot REQUIRES loggedInSelector so the record-time expiry guard can run
      // (fail-closed). Set this true to record without the guard, accepting that an
      // expired session would be recorded.
      allowUnguardedLiveCapture: z.boolean().default(false),
    }).strict().optional(),
  }).strict().default({}),
  // Brand cards (production-polish S5): cold-open title card + closing URL
  // card, rendered on the backdrop gradient as ordinary silent segments.
  brand: z.object({
    title: z.string(),
    subtitle: z.string().optional(),
    url: z.string().optional(),
    // Large opening line drawn on the frame-0 title card (Shorts hook).
    hook: z.string().trim().min(1, "brand.hook must not be blank").max(60, "brand.hook must be at most 60 characters").optional(),
    accent: hexColor().default("#3fb950"),
    // Backward-compatible shared switch. titleCard/endCard, when declared,
    // override only their own side so an artifact-first piece can cold-open on
    // proof while retaining the generated disclosure/end-screen card.
    cards: z.boolean().default(true),
    titleCard: z.boolean().optional(),
    endCard: z.boolean().optional(),
    titleSec: z.number().min(0.5).default(2.2),
    endSec: z.number().min(0.5).default(3.0),
    // Render the title and end cards as animated HTML with HyperFrames. No
    // default on purpose (AC1): a default would add a key to every existing
    // config's parsed object and change its hash.
    motion: z.boolean().optional(),
  }).strict().transform((b) => ({
    ...b,
    titleCard: b.titleCard ?? b.cards,
    endCard: b.endCard ?? b.cards,
  })).optional(),
  // Optional CSS injected into every captured page before interaction. Use to
  // stabilise capture of dashboards taller than the output frame — e.g. bound a
  // growing list's height so the document never overflows the viewport (which
  // otherwise makes the browser scale the page down, producing a "breathing"
  // zoom between shots).
  captureCss: z.string().optional(),
}).strict().superRefine((c, ctx) => {
  if (c.optionalIntro && (!Number.isFinite(c.fps) || c.fps <= 0 ||
      Math.abs(c.optionalIntro.durationSec * c.fps - Math.round(c.optionalIntro.durationSec * c.fps)) > 1e-6)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["optionalIntro", "durationSec"],
      message: "optional intro duration must select a whole number of frames at the configured fps" });
  }
}).transform((c) => ({
  // Fill the canvas from the platform preset so resolution is always concrete
  // downstream; an explicit resolution wins (spec AC1).
  ...c,
  resolution: c.resolution ?? PLATFORMS[c.platform].resolution,
}));
export type DemoConfig = z.infer<typeof DemoConfigSchema>;

/**
 * A pre-flight finding: one reason a script would not do what it says.
 *
 * "structural" kinds are decidable from the manifest alone (no browser);
 * "resolution" kinds require loading the page the shot actually opens.
 */
export type PreflightFindingKind =
  /** Browser-driven shot references a selector but declares no goto: runs on about:blank. */
  | "no-navigation"
  /** An action that cannot run without a selector declares none. */
  | "missing-selector"
  /** A prebaked shot's clip is absent at its resolved path. */
  | "missing-clip"
  /** A finished full-bleed clip cannot fill the declared output canvas without bars. */
  | "invalid-clip-geometry"
  /** The page a shot opens could not be loaded, or returned a non-OK status. */
  | "unreachable"
  /** Prebaked shot declares selector actions, which capture short-circuits and never runs. */
  | "prebaked-actions"
  /** Selector resolved to zero elements. */
  | "no-match"
  /** Selector resolved to more than one element; querySelector would take the first. */
  | "ambiguous"
  /** Selector threw in page context (not a valid CSS selector). */
  | "invalid-selector"
  /** Shot could not be resolved by the gate (e.g. auth-walled live target). Reported, never silent. */
  | "unverified";

export interface PreflightFinding {
  shotId: string;
  kind: PreflightFindingKind;
  /** "blocking" fails the run; "info" is reported and does not gate. */
  severity: "blocking" | "info";
  selector?: string;
  /** Observed match count, when the gate got far enough to count. */
  matches?: number;
  message: string;
}

export interface Alignment { chars: string[]; startSec: number[]; endSec: number[]; }
export type TimingSource = "provider" | "aligned" | "estimated";
export interface TtsResult { shotId: string; audioPath: string; durationSec: number; alignment: Alignment; timing?: TimingSource; }
export interface TimelineEntry { shotId: string; startSec: number; durationSec: number; }
