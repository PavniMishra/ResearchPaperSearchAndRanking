import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { loadEngine, search } from './search-service.mjs';
import { readingList, workspaceId } from './api.mjs';
import { bibtex, ris } from '../../dist/search.mjs';
import { getAbstract, httpsUrl } from '../../dist/live.mjs';
import { infer } from '../../dist/ai.mjs';
import './style.css';

const initial = { query: 'retrieval augmented generation', scope: 'offline', mode: 'hybrid', author: '', from: '', to: '', group: '', oa: false, sort: 'relevance' };
const PAGE_SIZE = 12;
function download(content, name, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a'); link.href = url; link.download = name;
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function safeLink(url) { return httpsUrl(url) || undefined; }

function Summary({ paper }) {
  const [status, setStatus] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const controller = useRef(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function generate() {
    const task = new AbortController(); controller.current = task;
    const report = value => { if (!task.signal.aborted) setStatus(value); };
    setBusy(true); setResult(null); report('Retrieving source abstract…');
    try {
      const abstract = await getAbstract(paper, { signal: task.signal });
      if (!abstract) { report('No accessible abstract; no summary generated.'); return; }
      const input = abstract.text.split(/\s+/).slice(0, 300).join(' ');
      const output = await infer('summary', { text: input }, report);
      if (!task.signal.aborted) setResult({ ...output, provider: abstract.provider, url: abstract.url });
      report('AI-generated; verify against the source.');
    } catch (error) { report(error.message); }
    finally { if (!task.signal.aborted) setBusy(false); }
  }
  return <div className="summary"><button disabled={busy} onClick={generate}>{busy ? 'Generating…' : 'Generate T5 abstract summary'}</button>
    <p className="muted" role="status">{status}</p>
    {result && <div><p>{result.text}</p><small>Source: <a href={safeLink(result.url)} target="_blank" rel="noreferrer">{result.provider}</a> · T5-small · first 300 words at most, not a full-paper analysis.</small></div>}
  </div>;
}
function PaperCard({ paper, saved, toggle, pending }) {
  const [details, setDetails] = useState(false);
  return <article className="paper">
    <div className="paper-meta"><span>{paper.year} · {paper.source || 'Offline snapshot'}</span><span>{paper.citations} citations</span></div>
    <h3><a href={safeLink(paper.url)} target="_blank" rel="noreferrer">{paper.title}</a></h3>
    <p className="muted">{paper.authors.join(', ') || 'Unknown authors'}{paper.venue ? ' · ' + paper.venue : ''}</p>
    <div className="topics">{paper.topics.slice(0, 4).map((topic, i) => <span key={i}>{topic}</span>)}</div>
    <div className="actions">
      <button disabled={pending} onClick={() => toggle(paper)}>{saved ? 'Remove from list' : 'Save paper'}</button>
      <button onClick={() => download(bibtex(paper), 'citation.bib')}>BibTeX</button>
      <button onClick={() => download(ris(paper), 'citation.ris')}>RIS</button>
      <button onClick={() => setDetails(!details)} aria-expanded={details}>{details ? 'Hide summary' : 'AI summary'}</button>
    </div>
    {details && <Summary paper={paper}/>}
  </article>;
}

function App() {
  const [engine, setEngine] = useState(null);
  const [form, setForm] = useState(initial);
  const [rows, setRows] = useState([]);
  const [note, setNote] = useState('Loading offline index…');
  const [searchBusy, setSearchBusy] = useState(false);
  const [saved, setSaved] = useState([]);
  const [dbStatus, setDbStatus] = useState('Loading reading list…');
  const [pending, setPending] = useState(false);
  const [listView, setListView] = useState(false);
  const [page, setPage] = useState(0);
  const searchTask = useRef(null);
  const workspace = useRef(null);
  const groups = engine ? [...new Set(engine.papers.flatMap(p => p.groups))].sort() : [];
  const field = (name, value) => setForm(prev => ({ ...prev, [name]: value }));
  useEffect(() => {
    let active = true;
    loadEngine().then(value => {
      if (!active) return;
      setEngine(value);
      setRows(value.search(initial.query, { mode: initial.mode }));
      setNote('Offline snapshot · ' + value.papers.length + ' indexed publications');
    }).catch(error => { if (active) setNote(error.message); });
    try {
      workspace.current = workspaceId();
      readingList(workspace.current).then(value => {
        if (active) { setSaved(value); setDbStatus('Reading list connected'); }
      }).catch(error => { if (active) setDbStatus(error.message); });
    } catch (error) { setDbStatus('Workspace storage unavailable: ' + error.message); }
    return () => { active = false; searchTask.current?.abort(); };
  }, []);
  async function submit(e) {
    e.preventDefault();
    if (!engine) return;
    const query = form.query.trim();
    if (form.scope === 'live' && !query) { setNote('Enter a query for live search.'); return; }
    if (form.from && form.to && Number(form.from) > Number(form.to)) { setNote('From year must not exceed to year.'); return; }
    searchTask.current?.abort();
    const task = new AbortController(); searchTask.current = task;
    const report = value => { if (!task.signal.aborted) setNote(value); };
    setSearchBusy(true); setRows([]); setPage(0); setListView(false); report('Searching…');
    const options = { query, scope: form.scope, mode: form.mode, sort: form.sort, filters: {
      author: form.author.trim(), from: Number(form.from), to: Number(form.to), group: form.scope === 'offline' ? form.group : '', oa: form.oa
    } };
    try {
      const result = await search(engine, options, { signal: task.signal, infer, onProgress: report });
      if (!task.signal.aborted) { setRows(result.rows); report(result.note); }
    } catch (error) {
      if (!task.signal.aborted) {
        if (form.scope === 'live') {
          const fallback = engine.search(query, { mode: 'keyword', filters: options.filters, sort: form.sort });
          setRows(fallback); report('Live search unavailable · showing offline BM25 results. ' + error.message);
        } else report(error.message);
      }
    } finally { if (!task.signal.aborted) setSearchBusy(false); }
  }
  async function toggle(paper) {
    if (!workspace.current) return;
    setPending(true);
    try {
      if (saved.some(p => p.id === paper.id)) {
        await readingList(workspace.current, { method: 'DELETE', paperId: paper.id });
        setSaved(prev => prev.filter(p => p.id !== paper.id));
      } else {
        const stored = await readingList(workspace.current, { method: 'PUT', paper });
        setSaved(prev => [stored, ...prev.filter(p => p.id !== stored.id)]);
      }
      setDbStatus('Reading list updated');
    } catch (error) { setDbStatus(error.message); }
    finally { setPending(false); }
  }
  const papers = listView ? saved : rows.map(row => row.paper);
  const lastPage = Math.max(0, Math.ceil(papers.length / PAGE_SIZE) - 1);
  useEffect(() => { setPage(value => Math.min(value, lastPage)); }, [lastPage]);
  const displayed = papers.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const switchView = value => { setListView(value); setPage(0); };
  return <main>
    <header><div className="brand">Research<span>Lens</span></div><nav><a href="/legacy/">Classic demo &amp; evaluation</a><a href="/docs">API docs</a></nav></header>
    <section className="hero"><h1>Discover research. Build your reading list.</h1><p>Search live literature or the offline index, compare retrieval approaches and save publications to your workspace.</p></section>
    <form onSubmit={submit} className="search-form">
      <label className="query">Search publications<input value={form.query} maxLength={200} onChange={e => field('query', e.target.value)} placeholder="e.g. retrieval augmented generation"/></label>
      <div className="filters">
        <label>Source<select value={form.scope} onChange={e => field('scope', e.target.value)}><option value="offline">Offline index</option><option value="live">Live literature</option></select></label>
        <label>Ranking<select value={form.mode} onChange={e => field('mode', e.target.value)}><option value="keyword">BM25</option><option value="semantic">LSA</option><option value="hybrid">BM25 + LSA</option><option value="neural">MiniLM</option><option value="neural-hybrid">BM25 + MiniLM</option></select></label>
        <label>Author<input value={form.author} maxLength={120} onChange={e => field('author', e.target.value)} placeholder="Any author"/></label>
        <label>From year<input type="number" min="1000" max="2100" value={form.from} onChange={e => field('from', e.target.value)}/></label>
        <label>To year<input type="number" min="1000" max="2100" value={form.to} onChange={e => field('to', e.target.value)}/></label>
        <label>Research area<select disabled={form.scope === 'live'} value={form.group} onChange={e => field('group', e.target.value)}><option value="">All areas</option>{groups.map(g => <option key={g}>{g}</option>)}</select></label>
        <label>Sort<select value={form.sort} onChange={e => field('sort', e.target.value)}><option value="relevance">Relevance</option><option value="year">Newest</option><option value="citations">Most cited</option></select></label>
        <label className="check"><input type="checkbox" checked={form.oa} onChange={e => field('oa', e.target.checked)}/> Open access only</label>
      </div>
      <button type="submit" className="primary" disabled={!engine}>Search</button>
    </form>
    <div className="toolbar"><div className="tabs"><button aria-pressed={!listView} onClick={() => switchView(false)}>Results</button><button aria-pressed={listView} onClick={() => switchView(true)}>Reading list ({saved.length})</button></div><span className="muted" role="status">{dbStatus}</span></div>
    <div className="result-head"><div><h2>{listView ? 'Saved publications' : 'Search results'} ({papers.length})</h2><p className="muted" role="status">{listView ? 'Stored in PostgreSQL for this browser workspace. No account required.' : note}</p></div>{listView && saved.length > 0 && <button onClick={() => download(saved.map(bibtex).join('\n\n'), 'reading-list.bib')}>Export all BibTeX</button>}</div>
    {!displayed.length && <p className="empty">{searchBusy && !listView ? 'Searching…' : listView ? 'Save a paper to start your list.' : 'No matching publications.'}</p>}
    <div className="paper-grid">{displayed.map(paper => <PaperCard key={paper.id} paper={paper} saved={saved.some(p => p.id === paper.id)} toggle={toggle} pending={pending}/>)}</div>
    {papers.length > PAGE_SIZE && <div className="pagination"><button disabled={!page} onClick={() => setPage(x => x - 1)}>Previous</button><span>Page {page + 1} of {Math.ceil(papers.length / PAGE_SIZE)}</span><button disabled={(page + 1) * PAGE_SIZE >= papers.length} onClick={() => setPage(x => x + 1)}>Next</button></div>}
  </main>;
}
createRoot(document.getElementById('root')).render(<App />);
