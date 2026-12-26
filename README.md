# ResearchLens

**Academic literature discovery with BM25 and latent semantic retrieval.**

ResearchLens evolves the original Research Paper Search and Ranking academic project into a portable, publicly deployable browser application. Search a curated snapshot of real OpenAlex publication metadata, experiment with three retrieval methods, filter results, inspect related publications, compare sources, save a local reading list and download citations.

## Demo and setup

**[Try the public ResearchLens demo](https://researchlens-paper-discovery.recentmile64.chatgpt.site)** — no sign-in or API key required.

The bundled application needs no account, API key or database. Run from the repository root:

```bash
python -m http.server 8000 --directory dist
```

Visit http://localhost:8000. All search and query inference take place in the browser; the Python scripts are used offline for data ingestion and model training.

The public deployment uses the same static `dist/` assets. You can serve this directory from any static hosting provider.

## What was improved

- Replaced machine-specific paths, unavailable local SentenceTransformer files and embedding artifacts with a reproducible metadata collection and trained index.
- Collected **838 unique real bibliographic records** across 12 CS/AI topics from OpenAlex, with source IDs, authors, publication year, venue, topic metadata, links, citation counts and access status.
- Built BM25 keyword scoring, a 48-dimensional latent semantic analysis (TF-IDF + TruncatedSVD) model and reciprocal rank fusion hybrid ranking.
- Quantized the trained document and projection matrices to int8 for a compact browser-side inference index.
- Added research-area, year, author and open-access filters, pagination, related-paper recommendations, browser-local bookmarks, comparison of up to three publications and BibTeX/RIS export.
- Added 26 automated regression tests, a manually curated known-item evaluation, and GitHub Actions CI.

## Architecture

```mermaid
flowchart LR
    A[OpenAlex metadata API] --> B[Python ingestion and deduplication]
    B --> C[Publication snapshot JSON]
    C --> D[TF-IDF + TruncatedSVD]
    D --> E[Quantized semantic index]
    C --> F[Browser-side BM25 inverted index]
    E --> G[Browser semantic query projection]
    H[User query and filters] --> F
    H --> G
    F --> I[Reciprocal rank fusion or individual ranker]
    G --> I
    I --> J[Ranked papers and related sources]
    J --> K[Local reading list and citation export]
```

Keyword retrieval scores term frequency, rarity and document length. LSA uses title and topic metadata to learn a shared vector space; query tokens are projected using the same vocabulary and IDF. Reciprocal rank fusion combines independently ranked lists using 1/(60+rank). The semantic model is **classical latent semantic analysis, not a neural embedding or LLM**. A query with no recognized terms returns no results rather than inventing recommendations.

## Build or refresh metadata and index

Python 3.12, Node.js 22+.

```bash
python -m pip install -r requirements.txt
python scripts/ingest.py --per-query 70
python scripts/build_index.py
node --test tests/search.test.mjs
node scripts/evaluate.mjs
```

The ingest script uses the official [OpenAlex API](https://docs.openalex.org/), requesting only bibliographic metadata. OpenAlex may enforce API budgets and rate limits. Set `OPENALEX_API_KEY` as an environment variable if required; never put credentials in the repository or client JavaScript. The optional refresh changes the corpus: update the known-item judgments to match it before running the benchmark. The 838-record packaged snapshot is enough to run without external requests. Data collection deduplicates OpenAlex IDs and DOI, filters records flagged as retracted by the source, and stores the collection timestamp and query provenance. No abstracts, PDFs or full article text are bundled.

## Reference evaluation

See [qrels](docs/qrels.json) and [complete evaluation](dist/data/evaluation.json). The 12 queries contain manually selected known-relevant papers based on titles in a fixed corpus, **not exhaustive relevance labels or independent expert annotations**. Additional good papers may be unjudged. Ranking metrics are measured against that small label set, with the same corpus and conditions for every method.

| Method | Recall@10 | NDCG@10 | MRR@10 |
|---|---:|---:|---:|
| BM25 keyword | 0.594 | **0.549** | **0.720** |
| Latent semantic | 0.492 | 0.363 | 0.405 |
| Hybrid RRF | 0.594 | 0.469 | 0.555 |

Keyword and hybrid tie on known-item recall; keyword achieves higher rank quality on this dataset, so it is the default. Hybrid and semantic modes remain selectable for experimentation. No unsupported improvement claim is made. Median latency is measured in-process after loading the index; it excludes initial download and rendering. Performance varies by device. The report preserves per-query results and the exact corpus hash.

## Verification

```bash
node --test tests/search.test.mjs
node --check dist/app.mjs
```

Tests include corpus/index alignment, unique records, link protocols, tokenization, all retrieval modes, stable results, empty/OOV queries, filters, sorting, related papers, and citation formats.

## Data and limitations

- Source: OpenAlex public scholarly metadata. Visit https://openalex.org and https://docs.openalex.org/; credit the original papers when citing.
- This is a **bounded, metadata-only snapshot**, not an exhaustive live search of all literature. The search links to arXiv for discovery beyond the indexed collection.
- Source coverage, citation counts, publication dates, access labels and retraction status may change. Verify each publication and its access rights at the original link.
- Comparison shows metadata only; the app does not infer experimental claims, reproduce article text, or generate summaries without article evidence.
- Reading lists are stored locally in the user's browser, not in server-side accounts. No user tracking or external API credentials are required to search the bundled records.
- Future work: refresh automation, appropriately licensed full-text ingestion, neural embeddings, human-assessed relevance and citation-grounded RAG with verifiable source passages.

Original repository commit history is preserved. This upgrade replaces the earlier Python web-serving approach with offline Python model construction and an independently deployable client-side search engine.
