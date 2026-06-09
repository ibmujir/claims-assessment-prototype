# Claims AI Assessment Agent — Prototype

A working prototype of an AI-powered auto-insurance damage assessment workbench for a claims agent. Built as a take-home exercise for a Scale AI product role.

Photo upload → vision pass → cost synthesis → independent judge → deterministic rules → an auditable draft assessment ready for the agent to approve, edit, escalate, or send back to the policyholder.

## Architecture

```
[ photos + agent text claim ]
            │
            ▼
   Stage 1 · Vision pass    OpenAI gpt-5.5  · ~2.5s · blind to agent text
            │
            │ Perception { damageObservations, structuralConcern,
            │              photoQualityIssue, severity (FLOOR) }
            ▼
   Stage 2 · Synthesis      OpenAI gpt-5.5  · ~2.5s · text-only
            │
            │ SynthesisOutput { detectedDamage, severity (≥ Stage 1 floor),
            │                   estimate, costBreakdown, citations, routing,
            │                   crossCheck verdict }
            ▼
   Stage 3 · Judge          Anthropic claude-sonnet-4-6 · ~1.5s · cross-family
            │
            │ JudgeEvalOutput { 4 of 6 eval dimensions, reasoning-first }
            ▼
   Rule layer · deterministic floor — ~5ms
            │
            │ owns image quality (pixel check) + estimate ceiling
            │ overrides judge on the 2 dimensions it covers
            ▼
   [ Assessment ready for agent review ]
```

The model that produces the answer (OpenAI) is structurally separated from the model that grades it (Anthropic) — different family, different training run, different failure modes. Stage 1 severity is a **floor** for downstream stages; synthesis may escalate on text signals (e.g. "airbags deployed") but cannot lower it. Judge dimensions emit `{ reasoning, pass, reason }` with reasoning generated FIRST — schema order prevents post-hoc rationalization.

## Demo arcs

The seed data ships four scripted arcs that exercise each routing decision and one key architecture feature each. Open the inbox and click into them:

| Claim | Routes to | What it demos |
|---|---|---|
| `CLM-1080` | expedited_review | All 3 stages aligned → auto-approve flywheel |
| `CLM-1081` | human_review | Cross-check catches text understating photo damage |
| `CLM-1082` | escalate_senior_adjuster | Structural concern + airbag → autonomy-gated escalation |
| `CLM-1083` | request_more_photos | Rule layer overrides judge on pixel-resolution check |

Three additional `ready_to_run` claims (`CLM-1050` through `CLM-1052`) have photos but no canned assessment — use these to demo the live pipeline end-to-end against real model calls.

Tap the **↺ Reset** button in the workbench header to wipe an assessment + audit log so the same claim can be re-run through the pipeline.

## Run locally

Requires Node ≥ 20.

```bash
npm install
cp .env.local.example .env.local   # then fill in the two API keys
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Required environment variables

| Variable | Used by | Where to get it |
|---|---|---|
| `OPENAI_API_KEY` | Stages 1 + 2 (vision + synthesis) | platform.openai.com |
| `ANTHROPIC_API_KEY` | Stage 3 (independent judge) | console.anthropic.com |
| `STAGE3_JUDGE` | optional · `on` (default) / `off` to bypass the judge stage | demo-day insurance flag |

**Do not commit `.env.local`.** It is gitignored by default. The example file `.env.local.example` is what you check in.

### Without API keys

The prototype falls back to a synthetic intake assessment if the keys aren't set — useful for clicking around the UI but the cross-family architecture isn't exercised. The four `CLM-1080`-series demo arcs are pre-rendered canned data and render identically with or without keys.

## Project structure

```
src/
  app/
    api/
      claims/route.ts       intake form POST → save photos, create claim, run live
      assess/route.ts       re-run AI on a claim (canned or live)
      breakdown/route.ts    agent edits to costBreakdown
      decision/route.ts     approve / edit / request photos / escalate
      reset/route.ts        testing-only — wipe AI artifacts to re-run
    claims/[id]/page.tsx    workbench
    create/page.tsx         new-claim intake form
    orchestration/page.tsx  pipeline diagram + key design moves
    page.tsx                inbox / kanban
  components/
    workbench/
      workbench.tsx         the main claims workbench
      vision-pass-panel.tsx Stage 1 perception render
      ...
    audit-drawer.tsx        per-stage trace with model chips
    reset-claim-button.tsx  testing reset control
    run-ai-button.tsx       phased progress through the 3 stages
  lib/
    assess.ts               orchestrator — runs the 3 stages + rule layer
    assess-perception.ts    Stage 1 module (OpenAI vision)
    assess-synthesis.ts     Stage 2 module (OpenAI text)
    assess-eval.ts          Stage 3 module (Anthropic judge)
    eval-rules.ts           deterministic rule layer (image + estimate)
    openai-strict-schema.ts schema rewriter for OpenAI strict-mode json_schema
    assessment-schema.ts    Zod schemas for the Assessment type
    types.ts                domain types
    store.ts                in-memory claim store (resets on cold start)
    seed/claims.json        seeded canned claims + demo arcs
public/claims/              seeded damage photos
```

## What's intentionally NOT here

This is a 4-hour prototype scoped to an interview demo. Honest list of what production would need:

- **Persistent storage.** The store is in-memory and resets on cold start. Vercel serverless = every cold start wipes the inbox back to seed data.
- **Auth.** No login. The "claims agent" identity is implicit.
- **Retrieval.** Cost citations are model-grounded against carrier-corpus *styled* sources, not real RAG over a settled-claims database.
- **Carrier-tuned VLM.** Stage 1 is a general-purpose vision model. The PRD walks through what carrier tuning unlocks.
- **Concurrency.** Single-process in-memory map; concurrent writes would race.
- **Photo storage.** Photos are written to `public/claims/` on the dev server's filesystem. Production would use object storage with signed URLs.
- **Test coverage.** No unit / integration tests in this build.

## Acknowledgements

Take-home exercise specification: see the assignment document. Image credits for seed photos are tracked in `src/lib/seed/claims.json` where applicable.

This prototype was built with AI-assisted coding (Claude Code). Every architecture decision is defended in the accompanying PRD and live walkthrough.
