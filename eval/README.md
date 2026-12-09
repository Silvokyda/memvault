# Evaluation

The research question behind memvault:

> How does structured, status-aware memory affect an LLM's ability to continue long-running
> work across sessions and across different model providers?

## What exists now

`run_stale_facts.py`: **stale-fact retrieval**. Each scenario writes a history of
memories where later ones supersede earlier ones, then asks a question. We measure:

- **current fact top-1**: is the current fact ranked first?
- **stale in top-k**: does any outdated fact appear in the top k?

```bash
MEMVAULT_DATABASE_URL=postgresql+psycopg://... python eval/run_stale_facts.py
```

### Honest caveat

The status-aware strategy excludes superseded memories, so it scores perfectly *by
construction* once supersession has been recorded. The benchmark proves the retrieval
path behaves correctly and shows how badly plain vector memory does on the same data.
It does **not** show that models record supersession correctly in practice.

## Next experiments

1. **Supersession accuracy.** Give models (Claude, GPT, a local model) realistic
   multi-session transcripts with the MCP tools available. Measure how often they
   supersede correctly, miss a supersession, or supersede wrongly.
2. **Automatic conflict resolution.** Compare the model deciding against a dedicated
   judge on save, and against no supersession at all.
3. **Public benchmarks.** Run long-term conversational memory benchmarks (e.g.
   LongMemEval, LoCoMo; check for current versions) through memvault versus baselines:
   no memory, conversation summaries, plain vector retrieval.
4. **Cross-model handoff.** Start a task with model A, checkpoint, continue with model B.
   Measure task completion and how much re-explaining is needed.
5. **Cost.** Tokens of context injected versus answer accuracy.

Report negative results too.
