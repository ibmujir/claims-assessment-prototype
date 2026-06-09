type Stage = {
  num: string;
  title: string;
  oneLiner: string;
  inputs: string;
  output: string;
  budget: string;
  model: string;
  provider: "openai" | "anthropic" | "deterministic";
  tone: "vision" | "text" | "judge" | "rules";
};

const STAGES: Stage[] = [
  {
    num: "1",
    title: "Vision pass",
    oneLiner: "Sees the photos. Blind to the agent's text.",
    inputs: "Photos only",
    output: "Perception · severity floor",
    budget: "~2.5s",
    model: "gpt-5.5",
    provider: "openai",
    tone: "vision",
  },
  {
    num: "2",
    title: "Synthesis",
    oneLiner: "Reads perception + agent text. Cross-checks them.",
    inputs: "Perception + agent text",
    output: "Cost breakdown · routing · crossCheck",
    budget: "~2.5s",
    model: "gpt-5.5",
    provider: "openai",
    tone: "text",
  },
  {
    num: "3",
    title: "Independent judge",
    oneLiner: "Scores the draft. Reasons before voting. Different model family from the writer.",
    inputs: "Perception + synthesis",
    output: "4 of 6 eval dims",
    budget: "~1.5s",
    model: "claude-sonnet-4-6",
    provider: "anthropic",
    tone: "judge",
  },
  {
    num: "R",
    title: "Rule layer",
    oneLiner: "Pixel + policy checks the model doesn't get to override.",
    inputs: "Assembled assessment",
    output: "Image quality · estimate ceiling",
    budget: "~5ms",
    model: "deterministic",
    provider: "deterministic",
    tone: "rules",
  },
];

const TONE_STYLES: Record<
  Stage["tone"],
  { card: string; badge: string; ring: string }
> = {
  vision: {
    card: "bg-white",
    badge: "bg-indigo-600 text-white",
    ring: "ring-indigo-200",
  },
  text: {
    card: "bg-white",
    badge: "bg-sky-700 text-white",
    ring: "ring-sky-200",
  },
  judge: {
    card: "bg-white",
    badge: "bg-amber-700 text-white",
    ring: "ring-amber-200",
  },
  rules: {
    card: "bg-stone-50",
    badge: "bg-slate-900 text-white",
    ring: "ring-slate-200",
  },
};

const KEY_MOVES: { headline: string; detail: string }[] = [
  {
    headline: "Vision runs blind",
    detail:
      "Stage 1 sees only the photos. Its severity is a floor downstream stages can escalate but never lower.",
  },
  {
    headline: "Cross-check is a field, not a vibe",
    detail:
      "Stage 2's first reasoning step classifies text-vs-photos as consistent · overstates · understates · contradictory. It becomes a chip on the assessment.",
  },
  {
    headline: "The grader is in a different family",
    detail:
      "Stages 1 + 2 run on OpenAI gpt-5.5. Stage 3 runs on Anthropic claude-sonnet-4-6. Different training run, different failure modes — not a same-family compromise.",
  },
  {
    headline: "Reasoning before verdict",
    detail:
      "Each judge dimension emits { reasoning, pass, reason } with reasoning generated FIRST. Schema order is the lever against post-hoc rationalization.",
  },
  {
    headline: "Rules trump the model",
    detail:
      "Image quality and the severity-cost ceiling are deterministic. The judge doesn't score them; the rule layer overrides any disagreement.",
  },
  {
    headline: "The audit drawer is a data engine",
    detail:
      "Every Stage 2 vs Stage 3 disagreement is a labeled training example for the next carrier-tuned fine-tune. The runtime is the data engine in miniature.",
  },
];

const V1_UPGRADES: string[] = [
  "Carrier-tuned VLM replaces general gpt-5.5 for Stage 1 — smaller, faster, day-one accuracy on this carrier's vehicle mix.",
  "RAG retrieval grounds Stage 2 cost citations against the carrier's settled-claims corpus instead of carrier-corpus-styled hallucinations.",
  "Rubric-tuned judge ensemble (≥2 voters, possibly a third family) replaces the single cross-family judge for high-stakes claims.",
  "Autonomy matrix routes per claim type, earned against measured accuracy — not a global toggle.",
];

export default function OrchestrationPage() {
  return (
    <div className="space-y-10">
      <header className="space-y-2">
        <h1 className="font-serif text-[28px] font-medium tracking-tight text-slate-900">
          Orchestration
        </h1>
        <p className="max-w-2xl text-[15px] leading-relaxed text-slate-700">
          Three model calls plus a rule layer. The model that produces the
          answer is{" "}
          <span className="font-medium text-slate-900">
            not the model that grades it
          </span>
          .
        </p>
      </header>

      <Pipeline />
      <KeyMoves />
      <V1Upgrade />
    </div>
  );
}

function Pipeline() {
  return (
    <section>
      <div className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-slate-500">
        Pipeline · ~6–9s end-to-end
      </div>
      <ol className="mt-3 grid gap-3 lg:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr] lg:items-stretch lg:gap-2">
        {STAGES.map((stage, i) => (
          <StageRow key={stage.num} stage={stage} isLast={i === STAGES.length - 1} />
        ))}
      </ol>
    </section>
  );
}

const PROVIDER_BADGE: Record<Stage["provider"], string> = {
  openai: "bg-emerald-100 text-emerald-800",
  anthropic: "bg-amber-100 text-amber-900",
  deterministic: "bg-slate-100 text-slate-600",
};

function StageRow({ stage, isLast }: { stage: Stage; isLast: boolean }) {
  const style = TONE_STYLES[stage.tone];
  return (
    <>
      <li
        className={`flex flex-col gap-2 rounded-lg border border-stone-200 p-4 shadow-[0_1px_2px_rgba(20,20,20,0.03)] ring-1 ${style.ring} ${style.card}`}
      >
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex h-6 w-6 flex-none items-center justify-center rounded-full font-mono text-[11px] font-medium ${style.badge}`}
          >
            {stage.num}
          </span>
          <span className="text-[14.5px] font-medium text-slate-900">
            {stage.title}
          </span>
          <span className="ml-auto rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
            {stage.budget}
          </span>
        </div>
        <p className="text-[13px] leading-relaxed text-slate-700">
          {stage.oneLiner}
        </p>
        <div className="mt-auto space-y-1 border-t border-dashed border-stone-200 pt-2 text-[11.5px]">
          <div className="flex items-center gap-1.5">
            <span className="font-mono uppercase tracking-wider text-slate-400">
              model
            </span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${PROVIDER_BADGE[stage.provider]}`}
            >
              {stage.model}
            </span>
          </div>
          <div className="flex gap-1.5">
            <span className="font-mono uppercase tracking-wider text-slate-400">
              in
            </span>
            <span className="text-slate-600">{stage.inputs}</span>
          </div>
          <div className="flex gap-1.5">
            <span className="font-mono uppercase tracking-wider text-slate-400">
              out
            </span>
            <span className="text-slate-700">{stage.output}</span>
          </div>
        </div>
      </li>
      {!isLast && <Arrow />}
    </>
  );
}

function Arrow() {
  return (
    <div className="hidden self-center text-stone-300 lg:flex lg:items-center lg:justify-center">
      <svg
        aria-hidden
        width="20"
        height="14"
        viewBox="0 0 20 14"
        fill="none"
        className="text-stone-300"
      >
        <path
          d="M1 7h17m-4-4 4 4-4 4"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

function KeyMoves() {
  return (
    <section>
      <div className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-slate-500">
        Key design moves
      </div>
      <ul className="mt-3 grid gap-3 md:grid-cols-2">
        {KEY_MOVES.map((m) => (
          <li
            key={m.headline}
            className="rounded-lg border border-stone-200 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(20,20,20,0.03)]"
          >
            <div className="text-[14px] font-medium text-slate-900">
              {m.headline}
            </div>
            <p className="mt-1 text-[12.5px] leading-relaxed text-slate-600">
              {m.detail}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function V1Upgrade() {
  return (
    <section>
      <div className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-slate-500">
        What changes in V1
      </div>
      <ul className="mt-3 space-y-2">
        {V1_UPGRADES.map((u, i) => (
          <li
            key={i}
            className="grid grid-cols-[18px_1fr] gap-2 rounded-md border border-amber-200/60 bg-amber-50/50 px-3 py-2 text-[13px] leading-relaxed text-slate-800"
          >
            <span className="mt-0.5 font-mono text-[11px] font-medium text-amber-800">
              →
            </span>
            <span>{u}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
