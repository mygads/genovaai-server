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
