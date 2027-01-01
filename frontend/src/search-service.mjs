// Reuse the same ranking and live metadata adapters as the GitHub Pages demo.
import { SearchEngine } from '../../dist/search.mjs';
import { liveSearch, filterLive, dedupe, MAX_LIVE } from '../../dist/live.mjs';
import { bm25, classicalRank, fuse, modelText, neuralCandidates, neuralRank, sortRows } from '../../dist/rank.mjs';

export async function loadEngine(fetcher = fetch) {
  const data = await Promise.all(['papers.json', 'index.json'].map(async asset => {
    const response = await fetcher('/api/catalog/' + asset);
    if (!response.ok) throw Error('Could not load the offline index.');
    return response.json();
  }));
  return new SearchEngine(...data);
}

export async function search(engine, { query, scope, mode, filters, sort }, {
  signal, infer, onProgress = () => {}, discover = liveSearch
} = {}) {
  const deep = mode === 'neural' || mode === 'neural-hybrid';
  let candidates, rows, note, live = scope === 'live';
  if (live) {
    const found = await discover(query, filters, 1, { signal });
    let records = found.records;
    let next = found;
    note = found.provider + ' · live metadata' + (found.fallback ? ' (fallback)' : '');
    if (!deep) {
      for (let page = 2; page <= 3 && next.hasMore; page++) {
        try {
          next = await discover(query, filters, page, { signal, provider: found.provider });
          records = dedupe([...records, ...next.records]).slice(0, MAX_LIVE);
        } catch (error) {
          if (signal?.aborted) throw error;
          note += ' · later page unavailable; showing partial results';
          break;
        }
      }
    }
    candidates = records.filter(p => filterLive(p, filters));
    note += ' · ' + records.length + ' fetched candidates';
  } else {
    note = 'Offline snapshot · ' + engine.papers.length + ' indexed publications';
    candidates = deep && query ? neuralCandidates(engine, query, filters, 40) : [];
  }

  if (deep && query && candidates.length) {
    const bounded = candidates.slice(0, 40);
    try {
      const ai = await infer('embed', { query, docs: bounded.map(modelText) }, onProgress);
      const neural = neuralRank(bounded, ai.query, ai.vectors);
      rows = sortRows(mode === 'neural-hybrid' ? fuse([['keyword', bm25(query, bounded)], ['neural', neural]]) : neural, sort);
      note += ' · MiniLM reranked ' + bounded.length + ' candidates';
    } catch (error) {
      if (signal?.aborted) throw error;
      note += ' · MiniLM unavailable; BM25 fallback';
    }
  }
  if (!rows) {
    if (live) {
      rows = classicalRank(query, candidates, engine, deep ? 'keyword' : mode, sort);
      if (!rows.length && candidates.length) {
        rows = sortRows(candidates.map((paper, i) => ({ paper, score: 1 / (i + 1) })), sort);
        note += ' · provider relevance fallback';
      }
    } else {
      rows = engine.search(query, { mode: deep ? 'keyword' : mode, filters, sort });
    }
  }
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  return { rows, note };
}
