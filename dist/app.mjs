import {SearchEngine,tokenize,citation,bibtex,ris} from "./search.mjs";
import {liveSearch,filterLive,dedupe,getAbstract,MAX_LIVE} from "./live.mjs";
import {classicalRank,modelText,neuralRank,neuralCandidates,bm25,fuse,sortRows} from "./rank.mjs";
import {infer} from "./ai.mjs";
import {evaluateShortlist} from "./benchmark.mjs";
import {findGaps} from "./gaps.mjs";
import {REVIEW_QUERIES,judgment,summarizeJudgments} from "./review.mjs";
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x};
const num=x=>Number(x).toLocaleString();
const action=(text,fn,cls)=>{const b=el("button",text,cls);b.type="button";b.addEventListener("click",fn);return b};
function href(url){
 try{const u=new URL(url);return u.protocol==="https:"&&!u.username&&!u.password?u.href:"https://openalex.org"}catch{return "https://openalex.org"}
}
function link(text,url,cls){const a=el("a",text,cls);a.href=href(url);a.target="_blank";a.rel="noopener noreferrer";return a}
function getSaved(){try{return new Set(JSON.parse(localStorage.getItem("researchlens.saved.v1")||"[]").filter(x=>typeof x==="string"))}catch{return new Set()}}
let engine,data,view="search",page=0,results=[],query="",selected=new Set(),saved=getSaved(),toastTimer;
const catalog=new Map();let remote={key:"",records:[],page:0,hasMore:false},searchSeq=0,searchAbort=null,activeAbstract=null;
function restoreRecords(){try{for(const p of JSON.parse(localStorage.getItem("researchlens.saved-records.v2")||"[]"))if(p&&typeof p.id==="string"&&typeof p.title==="string"&&Array.isArray(p.authors)&&Array.isArray(p.topics)&&Array.isArray(p.groups))catalog.set(p.id,p)}catch{}}
restoreRecords();
function sourceName(p){return p.source||"OpenAlex"}
function status(text){$("live-status").hidden=!text;$("live-status").textContent=text}
function recordsSaved(){return [...saved].map(id=>catalog.get(id)).filter(Boolean)}
function liveKey(q,f){return JSON.stringify([q,f.from,f.to,f.oa])}
function scopeIsLive(){return $("scope").value==="live"&&!!query}
const PAGE=10;
let completedSearch={query:"",mode:"keyword",desc:"",rows:[]};
let reviews=[];try{reviews=JSON.parse(localStorage.getItem("researchlens.reviews.v1")||"[]");if(!Array.isArray(reviews))reviews=[]}catch{}
function toast(text){$("toast").textContent=text;$("toast").hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").hidden=true,3000)}
function saveStore(){try{localStorage.setItem("researchlens.saved.v1",JSON.stringify([...saved]));localStorage.setItem("researchlens.saved-records.v2",JSON.stringify(recordsSaved().filter(p=>!engine?.byId.has(p.id))));}catch{toast("Browser storage unavailable; list kept for this session.")}$("saved-count").textContent=saved.size}
function toggleSaved(id){
 if(saved.has(id)){saved.delete(id);toast("Removed from reading list")}else{saved.add(id);toast("Added to reading list")}
 saveStore();if(view==="library")renderLibrary();else renderPage()
}
function download(text,name,mime){
 const url=URL.createObjectURL(new Blob([text],{type:mime})),a=document.createElement("a");
 a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function copy(text){
 try{await navigator.clipboard.writeText(text);toast("Citation copied")}catch{download(text,"citation.txt","text/plain");toast("Citation downloaded")}
}
function paperCard(p,ranking=null){
 const article=el("article",undefined,"paper");article.dataset.paperId=p.id;
 const top=el("div",undefined,"paper-top"),labels=el("div",undefined,"labels");
 labels.append(el("span",String(p.year),"tag year"),el("span",p.type==="preprint"?"Preprint":"Publication","tag"));
 if(p.openAccess)labels.append(el("span","Open access","tag oa"));
 labels.append(el("span",p.source?"Live · "+sourceName(p):"Snapshot","tag"));if(ranking?.neuralRank||ranking?.keywordRank||ranking?.semanticRank){const why=ranking.neuralRank&&ranking.keywordRank?"Keyword + MiniLM":ranking.neuralRank?"MiniLM":ranking.keywordRank&&ranking.semanticRank?"Keyword + LSA":ranking.keywordRank?"Keyword match":"LSA match";labels.append(el("span",why,"tag"))}
 top.append(labels);
 const s=action(saved.has(p.id)?"Saved":"Save",()=>toggleSaved(p.id));s.setAttribute("aria-label",(saved.has(p.id)?"Remove from":"Add to")+" reading list: "+p.title);s.setAttribute("aria-pressed",String(saved.has(p.id)));top.append(s);article.append(top);
 const title=action(p.title,()=>showDetail(p),"paper-title text-button");article.append(title);
 const authors=p.authors.slice(0,4).join(", ")+(p.authorCount>4?", et al.":"");
 article.append(el("p",authors||"Author information unavailable","authors"),el("p",(p.venue?p.venue+" · ":"")+num(p.citations)+" citations in "+sourceName(p),"venue"));
 if(p.topics.length){let tags=el("div",undefined,"topics");p.topics.slice(0,3).forEach(t=>tags.append(el("span",t,"topic")));article.append(tags)}
 const foot=el("div",undefined,"paper-foot"),buttons=el("div",undefined,"buttons");
 buttons.append(link("Open paper",p.url),action("Citation",()=>copy(citation(p))),action("Details & related",()=>showDetail(p)));
 foot.append(buttons);
 const c=el("label",undefined,"comparison-check");const input=el("input");input.type="checkbox";input.checked=selected.has(p.id);input.setAttribute("aria-label","Compare "+p.title);
 input.addEventListener("change",()=>{if(input.checked){if(selected.size>=3){input.checked=false;toast("Compare up to three papers.");return}selected.add(p.id)}else selected.delete(p.id);updateTray()});c.append(input,el("span","Compare"));foot.append(c);article.append(foot);return article
}
function updateTray(){
 $("comparison-tray").hidden=selected.size===0;$("selection-label").textContent=selected.size+" selected for comparison";$("compare").disabled=selected.size<2
}
function filters(){
 return {group:$("group").value,from:Number($("from").value)||null,to:Number($("to").value)||null,author:$("author").value.trim(),oa:$("oa").checked}
}
async function runSearch(resetPage=true,loadMore=false){
 if(!engine)return;
 const f=filters(),mode=$("mode").value,sort=$("sort").value,live=scopeIsLive(),seq=++searchSeq;
 searchAbort?.abort();searchAbort=new AbortController();const signal=searchAbort.signal;
 const current=()=>seq===searchSeq&&!signal.aborted;
 const deep=mode==="neural"||mode==="neural-hybrid";
 $("group").disabled=$("scope").value==="live";if($("group").disabled)f.group="";
 if(f.from&&f.to&&f.from>f.to){toast("From year must not exceed To year.");return}
 if(resetPage)page=0;
 $("results-title").textContent=query?"Results for “"+query+"”":"Browse publications";
 $("expand-search").href="https://arxiv.org/search/?query="+encodeURIComponent(query||"computer science")+"&searchtype=all";
 $("load-more").hidden=true;
 const t=performance.now();let desc="",rows;
 const report=x=>{if(current())status(x)};
 try {
  if(live){
   const key=liveKey(query,f);
   if(remote.key!==key||loadMore){
    const next=loadMore&&remote.key===key?remote.page+1:1;
    report("Searching live scholarly metadata…");
    if(!loadMore){results=[];renderPage();$("paper-list").replaceChildren(el("div","Fetching live publications…","empty"));$("results-count").textContent="Loading…"}
    const found=await liveSearch(query,f,next,{signal,provider:next>1?remote.provider:undefined});
    if(!current())return;
    const merged=dedupe(next===1?found.records:[...remote.records,...found.records]).slice(0,MAX_LIVE);
    remote={...found,key,records:merged,hasMore:found.hasMore&&merged.length<MAX_LIVE};
    for(const p of merged)catalog.set(p.id,p);
   }
   const candidates=remote.records.filter(p=>filterLive(p,f));
   desc=remote.provider+" live · "+num(remote.records.length)+" fetched of ~"+num(remote.total)+" source matches · "+new Date(remote.fetchedAt).toLocaleTimeString();
   if(remote.fallback)desc+=" · OpenAlex unavailable; Crossref fallback";
   if(f.author)desc+=" · author filter applies to fetched results";
   if(deep&&candidates.length){
    const bounded=candidates.slice(0,40);report(desc+" · Preparing MiniLM deep semantic ranking (up to 40 candidates)…");
    try{
     const ai=await infer("embed",{query,docs:bounded.map(modelText)},x=>report(desc+" · "+x));if(!current())return;
     const nn=neuralRank(bounded,ai.query,ai.vectors);
     rows=sortRows(mode==="neural-hybrid"?fuse([["keyword",bm25(query,bounded)],["neural",nn]]):nn,sort);
     desc+=" · MiniLM ranked "+bounded.length+" candidates";
    }catch(e){if(!current())return;rows=classicalRank(query,candidates,engine,"keyword",sort);desc+=" · AI unavailable: "+e.message+" · BM25 fallback";}
   }else if(deep)rows=[];
   else rows=classicalRank(query,candidates,engine,mode,sort);
   // Provider results with no local lexical / projected match are still discoverable, distinctly labelled.
   if(!rows.length&&candidates.length&&!deep){rows=sortRows(candidates.map((paper,i)=>({paper,score:1/(i+1)})),sort);desc+=" · source relevance fallback";}
   $("load-more").hidden=!remote.hasMore||deep;
  }else{
   desc=query?"Offline snapshot · 838 indexed publications":"Browse the offline snapshot, or enter a query for live discovery.";
   if(deep&&query){
    const candidates=neuralCandidates(engine,query,f,40);if(!candidates.length){rows=[];desc+=" · no classical shortlist candidates";}
    else{report("MiniLM deep semantic reranking · preparing up to 40 offline candidates…");try{const ai=await infer("embed",{query,docs:candidates.map(modelText)},report);if(!current())return;const nn=neuralRank(candidates,ai.query,ai.vectors);rows=sortRows(mode==="neural-hybrid"?fuse([["keyword",bm25(query,candidates)],["neural",nn]]):nn,sort);desc+=" · MiniLM reranked "+candidates.length+" classical shortlist candidates";}
    catch(e){if(!current())return;rows=engine.search(query,{mode:"keyword",filters:f,sort});desc+=" · AI unavailable: "+e.message+" · BM25 fallback";}}
   }else rows=engine.search(query,{mode:deep?"keyword":mode,filters:f,sort});
  }
 }catch(e){if(!current())return;desc="Live source unavailable: "+e.message+" · Showing the offline snapshot instead.";rows=engine.search(query,{mode:deep?"keyword":mode,filters:f,sort});}
 if(!current())return;
 results=rows||[];if(page*PAGE>=results.length)page=0;
 $("results-count").textContent=num(results.length)+" ranked results · "+((performance.now()-t)/1000).toFixed(2)+" s elapsed";
 completedSearch={query,mode,desc,rows:results.slice()};status(desc);renderPage();if(view==="gaps")renderGaps();if(view==="review")renderReview();
}

function renderPage(){
 const container=$("paper-list");container.replaceChildren();const subset=results.slice(page*PAGE,(page+1)*PAGE);
 if(!subset.length)container.append(el("div","No matching papers. Try another query, change the search mode or reset filters.","empty"));
 for(const r of subset)container.append(paperCard(r.paper,r));
 $("page-info").textContent=results.length?(page*PAGE+1)+"–"+Math.min((page+1)*PAGE,results.length)+" of "+num(results.length):"No results";
 $("prev").disabled=page===0;$("next").disabled=(page+1)*PAGE>=results.length;updateTray();
}
function renderLibrary(){
 const container=$("library-list");container.replaceChildren();
 const papers=recordsSaved();
 if(!papers.length)container.append(el("div","Your reading list is empty. Save relevant publications from Discover.","empty"));
 papers.forEach(p=>container.append(paperCard(p)));$("export-bib").disabled=!papers.length;$("export-ris").disabled=!papers.length
}
function exportSaved(format){
 const rows=recordsSaved();if(!rows.length)return;
 download(rows.map(format==="bib"?bibtex:ris).join("\n\n"),"researchlens-reading-list."+format,"text/plain");toast("Reading list exported")
}
function showDialog(title){$("dialog-title").textContent=title;$("dialog-body").replaceChildren();if(!$("dialog").open)$("dialog").showModal();return $("dialog-body")}
function showDetail(p){
 activeAbstract?.abort();activeAbstract=new AbortController();const detailSignal=activeAbstract.signal;
 const body=showDialog("Publication details");
 body.append(link(p.title,p.url,"detail-link"),el("p",p.authors.join(", ")+(p.authorCount>p.authors.length?", et al.":""),"authors"),el("p",p.year+" · "+(p.venue||"Venue not specified")+" · "+num(p.citations)+" citations","venue"));
 let links=el("div",undefined,"buttons");links.append(link("Read source",p.url));if(/^W\d+$/.test(p.id))links.append(link("OpenAlex record","https://openalex.org/"+p.id));
 if(p.oaUrl)links.append(link("Open-access copy",p.oaUrl));
 body.append(links,el("h3","Indexed topics"),el("p",p.topics.join(" · ")||"No topic information supplied by OpenAlex.","muted"));
 body.append(el("h3","Citation"),el("div",citation(p),"citation-box"));
 const btns=el("div",undefined,"buttons");btns.append(action("Copy citation",()=>copy(citation(p))),action("Download BibTeX",()=>download(bibtex(p),p.id+".bib","text/plain")),action("Save / remove",()=>toggleSaved(p.id)));body.append(btns);
 body.append(el("p","This record contains bibliographic metadata. Read the original paper to verify its methods and findings.","muted"));
 const aiBox=el("section",undefined,"summary-box");aiBox.append(el("h3","AI abstract summary"),el("p","Generate a short T5-small summary of a source abstract on your device. Model download required; the output may omit or distort findings. No full-paper analysis.","muted"));
 const aiStatus=el("p","", "muted");aiStatus.setAttribute("role","status");const output=el("div",undefined,"summary-output");output.hidden=true;
 const generate=action("Generate abstract summary",async()=>{generate.disabled=true;aiStatus.textContent="Retrieving the source abstract…";output.hidden=true;
 try{const a=await getAbstract(p,{signal:detailSignal});if(detailSignal.aborted)return;if(!a){aiStatus.textContent="No source abstract is available. No summary generated.";return}
  const words=a.text.split(/\s+/);const input=words.slice(0,300).join(" ");const truncated=words.length>300;
  const r=await infer("summary",{text:input},x=>{if(!detailSignal.aborted)aiStatus.textContent=x});if(detailSignal.aborted)return;
  output.replaceChildren(el("strong","Model-generated summary"),el("p",r.text),el("p","Source abstract: "+a.provider+(truncated?" · input limited to first 300 words.":"")+" · Model: T5-small.","muted"),link("Verify against original source",a.url));output.hidden=false;aiStatus.textContent="Generated from source abstract; verify all claims.";
 }catch(e){if(!detailSignal.aborted)aiStatus.textContent="Summary unavailable: "+e.message}finally{generate.disabled=false}},"primary");
 aiBox.append(generate,aiStatus,output);body.append(aiBox,el("h3","Related publications"));
 const related=engine.byId.has(p.id)?engine.related(p.id,5):classicalRank(p.title,remote.records.filter(x=>x.id!==p.id),engine,"hybrid").slice(0,5);
 if(!related.length)body.append(el("p","No related papers in this index.","muted"));
 for(const r of related){const div=el("div",undefined,"related-item");div.append(action(r.paper.title,()=>showDetail(r.paper)),el("p",r.paper.year+" · "+(r.paper.authors[0]||"Unknown author")+" · "+(r.paper.venue||"Publication")));body.append(div)}
}
function showComparison(){
 const papers=[...selected].map(id=>catalog.get(id)).filter(Boolean);
 if(papers.length<2){toast("Select two or three papers in Discover.");return}
 const body=showDialog("Compare publications");body.append(el("p","Compare verified metadata side by side. This is not a comparison of experimental findings.","muted"));
 const wrapper=el("div",undefined,"table-scroll"),table=el("table",undefined,"compare-table");
 const head=el("thead"),hr=el("tr");hr.append(el("th","Publication"));papers.forEach(p=>{const th=el("th");th.append(link(p.title,p.url));hr.append(th)});head.append(hr);table.append(head);
 const tb=el("tbody");
 const rows=[["Year",p=>p.year],["Authors",p=>p.authors.slice(0,5).join(", ")+(p.authorCount>5?", et al.":"")],["Venue",p=>p.venue||"Not supplied"],["Citations",p=>num(p.citations)],["Access",p=>p.openAccess?"Open access":"Not marked open access"],["Topics",p=>p.topics.join("; ")||"Not supplied"],["DOI / Source",p=>p.doi||p.url]];
 for(const [k,fn] of rows){const tr=el("tr");tr.append(el("th",k));for(const p of papers)tr.append(el("td",String(fn(p))));tb.append(tr)}table.append(tb);wrapper.append(table);body.append(wrapper,action("Download compared citations",()=>download(papers.map(bibtex).join("\n\n"),"researchlens-comparison.bib","text/plain")))
}
async function loadBenchmark(){
 const r=await fetch("./data/evaluation.json");if(!r.ok)throw Error("Evaluation report unavailable");const b=await r.json();
 const block=$("eval-cards");block.replaceChildren();
 for(const [k,v] of [["Real indexed papers",b.papers],["Known-item queries",b.queries],["Ranking methods",Object.keys(b.methods).length]]){const a=el("article");a.append(el("span",k),el("strong",num(v)));block.append(a)}
 const rows=$("eval-rows");rows.replaceChildren();for(const [k,v] of Object.entries(b.methods)){const tr=el("tr");tr.append(el("td",k),el("td",v.recall_at_10.toFixed(3)),el("td",v.ndcg_at_10.toFixed(3)),el("td",v.mrr_at_10.toFixed(3)),el("td",v.median_ms.toFixed(2)+" ms"));rows.append(tr)}
}
$("run-neural-eval").addEventListener("click",async()=>{
 const button=$("run-neural-eval"),status=$("neural-eval-status");button.disabled=true;$("neural-eval-results").hidden=true;
 try{
  const raw=await fetch("./data/evaluation.json");if(!raw.ok)throw Error("Benchmark labels unavailable.");
  const b=await raw.json(),labels=b.methods.keyword.details;
  const result=await evaluateShortlist(engine,labels,(query,docs,progress)=>infer("embed",{query,docs},progress),x=>status.textContent=x);
  const tbody=$("neural-eval-rows");tbody.replaceChildren();for(const [method,m] of Object.entries(result.methods)){const tr=el("tr");tr.append(el("td",method),el("td",m.recall.toFixed(3)),el("td",m.ndcg.toFixed(3)),el("td",m.mrr.toFixed(3)));tbody.append(tr)}
  $("neural-eval-results").hidden=false;status.textContent="Completed "+result.queries+" queries on identical shortlists. Known-item judgments are incomplete; no generalization claim.";
 }catch(e){status.textContent="Benchmark unavailable: "+e.message}finally{button.disabled=false}
});
async function showRecordedNeural(){
 if($("neural-eval-results").hidden===false||$("run-neural-eval").disabled)return;
 try{const r=await fetch("./data/neural-evaluation.json");if(!r.ok)return;const b=await r.json();if($("run-neural-eval").disabled)return;const body=$("neural-eval-rows");body.replaceChildren();
 for(const [method,m] of Object.entries(b.methods)){const tr=el("tr");tr.append(el("td",method),el("td",m.recall.toFixed(3)),el("td",m.ndcg.toFixed(3)),el("td",m.mrr.toFixed(3)));body.append(tr)}
 $("neural-eval-results").hidden=false;$("neural-eval-status").textContent="Recorded run: "+b.measured_at+" · "+b.queries+" queries · "+b.candidate_limit+" candidates per query (maximum). Rerun to reproduce.";
 }catch{}
}
function switchView(which){
 view=which;document.querySelectorAll(".view").forEach(x=>x.hidden=x.id!==which);document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x.dataset.view===which));
 if(!engine)return;if(which==="library")renderLibrary();else if(which==="benchmark"){loadBenchmark().catch(e=>toast(e.message));showRecordedNeural()}else if(which==="gaps")renderGaps();else if(which==="review")renderReview();else runSearch(false);
}
function setQuery(q){
 query=String(q||"").trim().slice(0,200);$("query").value=query;
 const url=new URL(location.href);if(query)url.searchParams.set("q",query);else url.searchParams.delete("q");history.replaceState(null,"",url);
 if(view!=="search"){page=0;switchView("search")}runSearch();
}
$("search-form").addEventListener("submit",e=>{e.preventDefault();setQuery($("query").value)});
document.querySelectorAll("[data-query]").forEach(b=>b.addEventListener("click",()=>setQuery(b.dataset.query)));
document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>switchView(b.dataset.view)));
for(const id of ["scope","mode","group","from","to","oa","author","sort"])$(id).addEventListener("change",()=>runSearch());
$("reset").addEventListener("click",()=>{for(const id of ["group","from","to","author"])$(id).value="";$("oa").checked=false;$("mode").value="keyword";$("sort").value="relevance";runSearch()});
$("prev").addEventListener("click",()=>{page=Math.max(0,page-1);renderPage();$("results-title").scrollIntoView({block:"start"})});
$("next").addEventListener("click",()=>{page++;renderPage();$("results-title").scrollIntoView({block:"start"})});
$("compare").addEventListener("click",showComparison);$("clear-comparison").addEventListener("click",()=>{selected.clear();renderPage()});
$("dialog-close").addEventListener("click",()=>$("dialog").close());$("dialog").addEventListener("close",()=>activeAbstract?.abort());$("load-more").addEventListener("click",()=>runSearch(false,true));$("export-bib").addEventListener("click",()=>exportSaved("bib"));$("export-ris").addEventListener("click",()=>exportSaved("ris"));
async function init(){
 try{
  const [dataRes,indexRes]=await Promise.all([fetch("./data/papers.json"),fetch("./data/index.json")]);if(!dataRes.ok||!indexRes.ok)throw Error("Index files unavailable");
  data=await dataRes.json();const index=await indexRes.json();engine=new SearchEngine(data,index);
  const groups=[...new Set(data.papers.flatMap(p=>p.groups))].sort();for(const g of groups){const option=el("option",g);option.value=g;$("group").append(option)}
  for(const p of engine.papers)catalog.set(p.id,p);saved=new Set([...saved].filter(id=>catalog.has(id)));saveStore();
  $("index-info").textContent=num(data.papers.length)+" real publication records across "+groups.length+" areas. Snapshot: "+data.collectedAt.slice(0,10)+".";
  $("status").textContent=num(data.papers.length)+" offline papers · Live academic search · No sign-in required";
  query=new URL(location.href).searchParams.get("q")?.slice(0,200)||"";$("query").value=query;
  switchView(view);
 }catch(e){$("status").textContent="Could not load the research index. Please reload the page. "+e.message;$("status").setAttribute("role","alert")}
}

function renderGaps(){
 const host=$("gap-results");host.replaceChildren();const {query:q,desc,rows}=completedSearch;
 if(!q){host.append(el("p","Search a topic in Discover first. A gap scan uses its most recently completed ranked results.","muted"));return}
 const r=findGaps(rows);host.append(el("h3","Coverage scan: "+q),el("p",r.annotated+" of "+r.sampleSize+" unique ranked papers supply topic metadata. "+desc,"muted"));
 if(!r.gaps.length){host.append(el("p","Insufficient topic coverage or no qualifying sparse co-occurrences. Crossref records do not supply comparable topic labels.","empty"));return}
 for(const g of r.gaps){const card=el("article",undefined,"paper");card.append(el("h3",g.topics.join(" + ")),el("p",g.support[0]+" and "+g.support[1]+" papers mention the topics separately or jointly; "+g.joint+" mention both (independence reference "+g.expected.toFixed(1)+").","muted"));
 g.examples.forEach((items,i)=>{card.append(el("strong","Example source records: "+g.topics[i]));for(const p of items){const row=el("p");row.append(link(p.title+" ("+p.year+")",p.url));card.append(row)}});card.append(action("Search this combination",()=>setQuery(g.query),"primary"));host.append(card)}
}
function renderReview(){
 const host=$("review-results");host.replaceChildren();const s=summarizeJudgments(reviews);$("review-status").textContent=s.judgments+" judgments · "+s.reviewers+" reviewer codes · "+s.queries+" queries · "+s.summaryReviews+" source-abstract reviews. Local records, not independently verified.";
 const {query:q,mode,rows}=completedSearch;if(!q||!rows.length){host.append(el("p","Run a search or select a task below, then return to this tab to review up to 10 ranked results.","muted"));return}
 host.append(el("h3","Review: "+q),el("p","Ranking mode: "+mode+". Mark each result after reading its source. 0 = irrelevant; 1 = weakly relevant; 2 = relevant; 3 = highly relevant.","muted"));
 rows.slice(0,10).forEach(({paper:p},i)=>{const card=el("article",undefined,"paper");card.append(link((i+1)+". "+p.title,p.url),el("p",p.year+" · "+(p.venue||"Publication"),"muted"));const select=el("select");select.setAttribute("aria-label","Relevance for "+p.title);for(const [value,label] of [["","Choose relevance"],["0","0 · irrelevant"],["1","1 · weak"],["2","2 · relevant"],["3","3 · highly relevant"]]){const opt=el("option",label);opt.value=value;select.append(opt)}
 const fidelity=el("select");fidelity.setAttribute("aria-label","Optional source-abstract fidelity");for(const [value,label] of [["","Not reviewed"],["supported","Fully supported"],["partly_supported","Partly supported"],["unsupported","Unsupported"],["unclear","Unclear"]]){const opt=el("option",label);opt.value=value;fidelity.append(opt)}const check=el("input");check.type="checkbox";const label=el("label",undefined,"check");label.append(check,el("span","I compared the actual generated summary with the source abstract (optional)."));
 const msg=el("p","","muted");card.append(el("label","Relevance"),select,action("Open details and generate summary",()=>showDetail(p)),label,fidelity,action("Save judgment",()=>{try{if(select.value==="")throw Error("Select relevance.");if(!$("review-consent").checked)throw Error("Consent to storing and exporting your anonymous judgment.");const r=judgment({query:q,paperId:p.id,title:p.title,url:p.url,rank:i+1,mode,relevance:Number(select.value),fidelity:fidelity.value||null,summaryReviewed:check.checked,reviewer:$("review-code").value.trim()});reviews=reviews.filter(x=>!(x.reviewer===r.reviewer&&x.query===r.query&&x.paperId===r.paperId&&x.mode===r.mode));reviews.push(r);localStorage.setItem("researchlens.reviews.v1",JSON.stringify(reviews));msg.textContent="Judgment saved.";const s=summarizeJudgments(reviews);$("review-status").textContent=s.judgments+" judgments · "+s.reviewers+" reviewer codes · "+s.queries+" queries · "+s.summaryReviews+" source-abstract reviews."}catch(e){msg.textContent=e.message}},"primary"),msg);host.append(card)});
}
for(const q of REVIEW_QUERIES){const option=el("option",q);option.value=q;$("review-task").append(option)}
$("review-start").addEventListener("click",()=>setQuery($("review-task").value));
$("review-export").addEventListener("click",()=>download(JSON.stringify({schema:1,records:reviews,summary:summarizeJudgments(reviews)},null,2),"researchlens-human-review.json","application/json"));
$("review-clear").addEventListener("click",()=>{if(confirm("Remove your local review records?")){localStorage.removeItem("researchlens.reviews.v1");reviews=[];renderReview()}});

init();
