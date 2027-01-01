import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SearchEngine } from '../../dist/search.mjs';
import { loadEngine, search } from './search-service.mjs';
import { readingList } from './api.mjs';

const data = JSON.parse(readFileSync(new URL('../../dist/data/papers.json', import.meta.url)));
const index = JSON.parse(readFileSync(new URL('../../dist/data/index.json', import.meta.url)));
const engine = new SearchEngine(data, index);
const parameters = { query: 'neural network', scope: 'offline', mode: 'hybrid', filters: {}, sort: 'relevance' };

test('catalog API loads the original index', async () => {
  const result = await loadEngine(async path => ({ ok: true, json: async () => path.endsWith('papers.json') ? data : index }));
  assert.equal(result.papers.length, 838);
});
test('offline ranking exactly matches the existing engine', async () => {
  const result = await search(engine, parameters);
  assert.deepEqual(result.rows, engine.search(parameters.query, { mode: 'hybrid' }));
});
test('live discovery preserves provider, filters and deduplication', async () => {
  const records = engine.search('neural network').slice(0, 4).map(x => x.paper);
  const calls = [];
  const result = await search(engine, { ...parameters, scope: 'live' }, {
    discover: async (q, f, page, opts) => {
      calls.push(opts.provider);
      return { provider: 'OpenAlex', records, hasMore: page === 1 };
    }
  });
  assert.deepEqual(calls, [undefined, 'OpenAlex']);
  assert.ok(result.rows.length > 0);
  assert.equal(new Set(result.rows.map(x => x.paper.id)).size, result.rows.length);
});
test('neural failure explicitly falls back to BM25', async () => {
  const result = await search(engine, { ...parameters, mode: 'neural-hybrid' }, { infer: async () => { throw Error('offline'); } });
  assert.match(result.note, /BM25 fallback/);
  assert.deepEqual(result.rows, engine.search(parameters.query, { mode: 'keyword' }));
});
test('neural ranking uses at most forty candidates', async () => {
  let count;
  const result = await search(engine, { ...parameters, mode: 'neural-hybrid' }, {
    infer: async (_, { docs }) => { count = docs.length; return { query: [1, 0], vectors: docs.map(() => [1, 0]) }; }
  });
  assert.ok(count > 0 && count <= 40);
  assert.match(result.note, /MiniLM reranked/);
});
test('client encodes Crossref identifier and workspace header', async () => {
  const result = await readingList('workspace', { method: 'DELETE', paperId: 'crossref:10.1000/x/y', fetcher: async (url, opts) => {
    assert.equal(new URL(url, 'http://localhost').searchParams.get('paper_id'), 'crossref:10.1000/x/y');
    assert.equal(opts.headers['X-Workspace-ID'], 'workspace');
    assert.equal(opts.method, 'DELETE');
    return { ok: true, status: 204 };
  } });
  assert.equal(result, undefined);
});
