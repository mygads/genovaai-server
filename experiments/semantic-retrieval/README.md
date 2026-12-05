# Isolated local embedding experiment
Run from this directory: npm ci, then node benchmark.mjs.
Downloads the pinned public multilingual-e5-small q8 model on the first run.
Synthetic fixture only, no provider keys or private documents. Not included in runtime images.
Measured Windows CPU: initial load 23077ms, RSS 495 MiB, steady RSS 477 MiB.
Lexical paraphrase top1 12/12, recall@5 12/12, MRR 1; query p95 34ms.
Cross-language paraphrase top1 2/12, recall@5 11/12, MRR .4403; query p95 31ms.
The lexical-only cross-language baseline was recall@5 2/12 and top1 0/12.
Do not enable this model by default until representative evaluation, rank fusion/reranking,
tenant-scoped indexing and Linux runtime memory/load tests satisfy release targets.

## Expanded bilingual comparison (2026-12-05)
Fixture: fixtures/bilingual-42.json, 42 topics and 84 paired Indonesian/English questions, including cross-language paraphrases and similar-topic distractors. Synthetic, author-labeled, not independently validated or a representative held-out user corpus.
Run from this experiment directory after npm ci:
- node benchmark-hybrid.mjs fixtures/bilingual-42.json --download
- node benchmark-hybrid.mjs fixtures/bilingual-42.json --base --download
Omit --download for offline cached execution. Pinned public model revisions in script. The lexical row is a simple token-overlap control, not the production PostgreSQL lexical retriever.
| Candidate | Top 1 | Recall@5 | MRR@5 |
| --- | ---: | ---: | ---: |
| Token overlap | 33/84 | 38/84 | 0.4196 |
| E5-small passage | 58/84 | 71/84 | 0.7454 |
| E5-small multi-view | 55/84 | 72/84 | 0.7365 |
| E5-small hybrid | 51/84 | 72/84 | 0.7018 |
| E5-base passage | 60/84 | 76/84 | 0.7954 |
| E5-base multi-view | 63/84 | 77/84 | 0.8187 |
| E5-base hybrid | 57/84 | 76/84 | 0.7726 |
Observed Windows query p95: small 21ms, base 168ms; steady RSS small 499 MiB, base 639 MiB. Measurements are not isolated production benchmarks. Best recall@5 91.7%, below 95% target. Do not enable default runtime embeddings; further held-out evaluation, tenant-scoped indexing, and resource testing required.

## Additional candidate: GTE multilingual base
Run node benchmark-gte.mjs fixtures/bilingual-42.json --download from the isolated experiment directory. Pinned onnx-community/gte-multilingual-base revision 2edbf5e, q8, model-card retrieval prefix and mean pooling. Passage top1 46/84, recall@5 74/84, MRR@5 .6655; multi-view top1 50/84, recall@5 71/84, MRR@5 .6982. Windows p95 110ms and RSS 723 MiB. Best prior E5-base multi-view remains 77/84 (91.7%). No deployment or target-achievement claim.
