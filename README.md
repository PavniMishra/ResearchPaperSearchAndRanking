# ResearchLens

**Live academic literature discovery, classical and transformer retrieval, and source-grounded AI abstract summaries.**

[Try ResearchLens — live GitHub Pages demo](https://pavnimishra.github.io/ResearchPaperSearchAndRanking/)

ResearchLens evolves the original Research Paper Search and Ranking project into a publicly usable academic discovery application. Search live scholarly metadata, compare ranking approaches, inspect source records, save publications, and export citations. No account or paid inference API key is required.

## What it does

- Searches the **live OpenAlex API**, with Crossref fallback on source errors. Fetch up to 120 metadata candidates per query (40 per request); author filtering applies to fetched records. Open-access filtering uses OpenAlex; Crossref's OA status is not inferred.
- Preserves the 838-paper offline OpenAlex snapshot (12 CS/AI research areas), 48-dimensional trained TF-IDF + TruncatedSVD index, BM25 inverted index and RRF baseline.
- Adds **MiniLM-L6-v2** (pretrained six-layer transformer, 384-dimensional embeddings) to perform on-device cosine similarity reranking and BM25 + MiniLM reciprocal rank fusion. Live model inference reranks up to 40 fetched candidates; offline model inference reranks up to 40 classical shortlist candidates, not the entire corpus.
- Adds **T5-small**, a pretrained text-to-text encoder-decoder Transformer, for optional AI-generated abstract summaries. The app fetches an abstract from OpenAlex or Crossref on request, never produces a summary from title alone, and labels the source and model. Summaries are not full-text analyses or guaranteed factual.
- Research-area (offline), publication-year, author and OA filters, citation exports (BibTeX/RIS), metadata comparison of up to three publications, related papers, and browser-local reading lists supporting both snapshot and live results.
- Explicit fallback for service errors, model failures and unavailable abstracts, race-safe search requests, bounded requests, no server-side account or paid model API, regression tests and CI.

## Quick start

From the repository root:

```bash
python -m http.server 8000 --directory dist
```

Visit http://localhost:8000. Static assets and the offline snapshot are self-contained. A network connection is required for live search and the first model downloads. The first neural query can be slow (MiniLM ONNX weights ~23 MB; T5 downloads additional model files). Subsequent inference benefits from browser/model caches; availability and speed vary by device, browser, network, and cache policy.

**Try it:** enter a query such as `retrieval augmented generation`, select **Live literature**, select **Deep semantic · MiniLM** or **Hybrid · BM25 + MiniLM**, and open **Details & related → Generate abstract summary** on a paper with an available source abstract. The Evaluation tab includes a recorded five-method benchmark and an on-device rerun button.

## Architecture

```mermaid
flowchart LR
  Q[User query] --> A[Live OpenAlex API]
  A -->|Source unavailable| B[Crossref API]
  A --> C[Normalize and deduplicate]
  B --> C
  O[838-record offline snapshot] --> D[Candidate generation]
  C --> D
  D --> K[BM25]
  D --> L[TF-IDF + SVD LSA]
  D --> M[MiniLM transformer embeddings]
  K --> R[RRF fusion or individual ranker]
  L --> R
  M --> R
  R --> P[Ranked papers]
  P --> S[Optional source abstract retrieval]
  S --> T[T5-small summary in Web Worker]
  P --> E[Save compare export citations]
```

### Retrieval methods

| Mode | Implementation |
|---|---|
| BM25 | Token overlap, term frequency, inverse document frequency and length normalization |
| LSA | TF-IDF projected into a 48-dimensional trained SVD space; cosine similarity |
| BM25 + LSA | Reciprocal rank fusion of the classical rankings |
| MiniLM | Quantized pretrained `all-MiniLM-L6-v2`; mean pooling + unit norm; 384-dimensional cosine ranking |
| BM25 + MiniLM | RRF of BM25 and transformer rankings on the same candidates |

RRF combines independent ranks using 1/(60 + rank), not incompatible raw scores. BM25 remains the fast default to avoid downloading a model for every visitor. The neural hybrid mode is available explicitly because it performed best on the recorded **equal-shortlist** experiment, not because a higher-quality result is guaranteed for all searches.

### Models and privacy

Inference runs in a dedicated browser Web Worker with pinned Transformers.js 3.7.3 and pinned Hugging Face model revisions:
- [MiniLM ONNX](https://huggingface.co/Xenova/all-MiniLM-L6-v2/tree/751bff37182d3f1213fa05d7196b954e230abad9), q8.
- [T5-small ONNX](https://huggingface.co/Xenova/t5-small/tree/4e0d91096b13cb313b43a14f35fdbb311a6d9728), q8.

Models are integrated, not trained from scratch. We use WASM CPU, quantized weights, bounded batches, and an in-memory embedding cache. Browser fetches live query text from OpenAlex or Crossref (their policies and quotas apply); model files are downloaded from Hugging Face and the runtime from jsDelivr. Query embeddings and T5 text generation are computed locally. Abstract input is limited to the first 300 words, with further tokenizer truncation if needed; generated output can be incomplete or inaccurate. Raw abstracts and summaries are not persisted or bundled. Reading lists persist metadata locally on the visitor's device.

## Reproducible evaluation

**Full snapshot (classical baselines)** — 12 queries, 48 known-relevant query-document pairs, 838 records. See [labels](docs/qrels.json) and [report](dist/data/evaluation.json).

| Retrieval | Recall@10 | NDCG@10 | MRR@10 |
|---|---:|---:|---:|
| BM25 | .594 | .549 | .720 |
| LSA | .492 | .363 | .405 |
| BM25 + LSA | .594 | .469 | .555 |

**Equal-shortlist benchmark (classical and neural)** — measured in Chrome with WASM on 2026-12-26; all five rankers use the same up-to-40-document classical shortlist per query, and recall uses all known relevant titles. Run it in the Evaluation tab. [Recorded report](dist/data/neural-evaluation.json).

| Retrieval | Recall@10 | NDCG@10 | MRR@10 |
|---|---:|---:|---:|
| BM25 | .611 | .517 | .574 |
| LSA | .515 | .383 | .381 |
| BM25 + LSA | .569 | .516 | .662 |
| MiniLM | .613 | .516 | .610 |
| BM25 + MiniLM | **.619** | **.574** | **.753** |

This is a small, non-exhaustive known-item evaluation, not independently annotated test data. Do not compare the shortlist and full-corpus tables directly: retrieval conditions differ. The results do not measure live search coverage, full-corpus neural recall, or summary fidelity. No claim of universal improvement is made.

## Data refresh and tests

Python 3.12, Node.js 22+.

```bash
python -m pip install -r requirements.txt
python scripts/ingest.py --per-query 70
python scripts/build_index.py
node --test tests/*.test.mjs
node scripts/evaluate.mjs
```

OpenAlex free access and quotas may change. Set `OPENALEX_API_KEY` locally as an environment variable if ingestion requires it; never embed secrets in client JS. Refreshing the snapshot invalidates the fixed known-item benchmark unless labels are reviewed. The existing bundled snapshot needs no external requests.

GitHub Actions runs the 54 regression tests, JavaScript syntax checks, and the offline classical evaluation on every push. Network adapters are tested with deterministic mocked responses; the live OpenAlex and Crossref endpoints, browser MiniLM inference, T5 generation and neural benchmark were separately exercised in manual integration testing. The mocked neural tests check the vector math, not pretrained model quality.

## Limitations and next steps

- Live metadata discovery is bounded by provider coverage and API availability. It is not an exhaustive index of every paper, and neural reranking does not search all documents in the providers' collections.
- Only abstracts available through the metadata APIs are summarized; protected PDF full text is not retrieved or processed. The model may omit or misstate details, so verify against the original source before citing. No claim that model output establishes experimental findings.
- Live metadata may have missing authors, DOI, access status, citation counts or retraction flags. Crossref access status is treated as unknown; check the original publication.
- On-device models are slower on some mobile or low-memory devices. If model download or inference fails, the app explicitly falls back to BM25 for ranking or reports summary unavailable.
- Independent relevance annotation, summary factuality evaluation, licensed full-text retrieval, and larger-corpus neural indexing are future work.

Source metadata: [OpenAlex API](https://docs.openalex.org/) and [Crossref REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api/). Model inference: [Transformers.js](https://huggingface.co/docs/transformers.js/).

Original repository history is preserved. This version keeps Python offline model construction, portable static hosting, and browser-local inference.

## Research coverage and independent evaluation upgrade

Topic coverage scans the most recent completed query's up-to-120 unique ranked records. It uses provider topic metadata, marginal counts, observed co-occurrence and a simple independence reference; sparse intersections include source papers from each topic and a follow-up query. These are **not established research gaps** or claims of novelty: query relevance, metadata omissions, incomplete sources and the small sample constrain interpretation. Crossref records without topic labels are not treated as evidence of gaps.

The User study tab includes 24 proposed search tasks, anonymous voluntary graded relevance judgments, optional source-abstract fidelity labels, deduplication, browser-local storage and JSON export. No reviewer data has been collected yet. See [independent evaluation protocol](docs/user-study.md). Existing recorded benchmark results remain unchanged until genuine new judgments are collected and analyzed.
