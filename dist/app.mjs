import {SearchEngine,tokenize,citation,bibtex,ris} from "./search.mjs";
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
const PAGE=10;
function toast(text){$("toast").textContent=text;$("toast").hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").hidden=true,3000)}
function saveStore(){try{localStorage.setItem("researchlens.saved.v1",JSON.stringify([...saved]));}catch{toast("Browser storage unavailable; list kept for this session.")}$("saved-count").textContent=saved.size}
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
 if(ranking?.keywordRank||ranking?.semanticRank){const why=ranking.keywordRank&&ranking.semanticRank?"Keyword + semantic":ranking.keywordRank?"Keyword match":"Semantic match";labels.append(el("span",why,"tag"))}
 top.append(labels);
 const s=action(saved.has(p.id)?"Saved":"Save",()=>toggleSaved(p.id));s.setAttribute("aria-label",(saved.has(p.id)?"Remove from":"Add to")+" reading list: "+p.title);s.setAttribute("aria-pressed",String(saved.has(p.id)));top.append(s);article.append(top);
 const title=action(p.title,()=>showDetail(p),"paper-title text-button");article.append(title);
 const authors=p.authors.slice(0,4).join(", ")+(p.authorCount>4?", et al.":"");
 article.append(el("p",authors||"Author information unavailable","authors"),el("p",(p.venue?p.venue+" · ":"")+num(p.citations)+" citations in OpenAlex","venue"));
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
function runSearch(resetPage=true){
 if(!engine)return;
 const f=filters();
 if(f.from&&f.to&&f.from>f.to){toast("From year must not exceed To year.");return}
 if(resetPage)page=0;
 const t=performance.now();
 results=engine.search(query,{mode:$("mode").value,filters:f,sort:$("sort").value});
 const elapsed=performance.now()-t;
 $("results-title").textContent=query?"Results for “"+query+"”":"Browse publications";
 $("results-count").textContent=num(results.length)+" matching records · "+elapsed.toFixed(1)+" ms retrieval";
 $("expand-search").href="https://arxiv.org/search/?query="+encodeURIComponent(query||"computer science")+"&searchtype=all";
 renderPage();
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
 const papers=[...saved].map(id=>engine.byId.get(id)).filter(i=>i!==undefined).map(i=>engine.papers[i]);
 if(!papers.length)container.append(el("div","Your reading list is empty. Save relevant publications from Discover.","empty"));
 papers.forEach(p=>container.append(paperCard(p)));$("export-bib").disabled=!papers.length;$("export-ris").disabled=!papers.length
}
function exportSaved(format){
 const rows=[...saved].map(id=>engine.byId.get(id)).filter(i=>i!==undefined).map(i=>engine.papers[i]);if(!rows.length)return;
 download(rows.map(format==="bib"?bibtex:ris).join("\n\n"),"researchlens-reading-list."+format,"text/plain");toast("Reading list exported")
}
function showDialog(title){$("dialog-title").textContent=title;$("dialog-body").replaceChildren();if(!$("dialog").open)$("dialog").showModal();return $("dialog-body")}
function showDetail(p){
 const body=showDialog("Publication details");
 body.append(link(p.title,p.url,"detail-link"),el("p",p.authors.join(", ")+(p.authorCount>p.authors.length?", et al.":""),"authors"),el("p",p.year+" · "+(p.venue||"Venue not specified")+" · "+num(p.citations)+" citations","venue"));
 let links=el("div",undefined,"buttons");links.append(link("Read source",p.url),link("OpenAlex record","https://openalex.org/"+p.id));
 if(p.oaUrl)links.append(link("Open-access copy",p.oaUrl));
 body.append(links,el("h3","Indexed topics"),el("p",p.topics.join(" · ")||"No topic information supplied by OpenAlex.","muted"));
 body.append(el("h3","Citation"),el("div",citation(p),"citation-box"));
 const btns=el("div",undefined,"buttons");btns.append(action("Copy citation",()=>copy(citation(p))),action("Download BibTeX",()=>download(bibtex(p),p.id+".bib","text/plain")),action("Save / remove",()=>toggleSaved(p.id)));body.append(btns);
 body.append(el("p","This record contains bibliographic metadata only. Read the original paper for methods, results and conclusions.","muted"),el("h3","Related publications"));
 const related=engine.related(p.id,5);
 if(!related.length)body.append(el("p","No related papers in this index.","muted"));
 for(const r of related){const div=el("div",undefined,"related-item");div.append(action(r.paper.title,()=>showDetail(r.paper)),el("p",r.paper.year+" · "+(r.paper.authors[0]||"Unknown author")+" · "+(r.paper.venue||"Publication")));body.append(div)}
}
function showComparison(){
 const papers=[...selected].map(id=>engine.papers[engine.byId.get(id)]).filter(Boolean);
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
function switchView(which){
 view=which;document.querySelectorAll(".view").forEach(x=>x.hidden=x.id!==which);document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x.dataset.view===which));
 if(!engine)return;if(which==="library")renderLibrary();else if(which==="benchmark")loadBenchmark().catch(e=>toast(e.message));else runSearch(false);
}
function setQuery(q){
 query=String(q||"").trim().slice(0,200);$("query").value=query;
 const url=new URL(location.href);if(query)url.searchParams.set("q",query);else url.searchParams.delete("q");history.replaceState(null,"",url);
 if(view!=="search"){page=0;switchView("search")}runSearch();
}
$("search-form").addEventListener("submit",e=>{e.preventDefault();setQuery($("query").value)});
document.querySelectorAll("[data-query]").forEach(b=>b.addEventListener("click",()=>setQuery(b.dataset.query)));
document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>switchView(b.dataset.view)));
for(const id of ["mode","group","from","to","oa","author","sort"])$(id).addEventListener("change",()=>runSearch());
$("reset").addEventListener("click",()=>{for(const id of ["group","from","to","author"])$(id).value="";$("oa").checked=false;$("mode").value="keyword";$("sort").value="relevance";runSearch()});
$("prev").addEventListener("click",()=>{page=Math.max(0,page-1);renderPage();$("results-title").scrollIntoView({block:"start"})});
$("next").addEventListener("click",()=>{page++;renderPage();$("results-title").scrollIntoView({block:"start"})});
$("compare").addEventListener("click",showComparison);$("clear-comparison").addEventListener("click",()=>{selected.clear();renderPage()});
$("dialog-close").addEventListener("click",()=>$("dialog").close());$("export-bib").addEventListener("click",()=>exportSaved("bib"));$("export-ris").addEventListener("click",()=>exportSaved("ris"));
async function init(){
 try{
  const [dataRes,indexRes]=await Promise.all([fetch("./data/papers.json"),fetch("./data/index.json")]);if(!dataRes.ok||!indexRes.ok)throw Error("Index files unavailable");
  data=await dataRes.json();const index=await indexRes.json();engine=new SearchEngine(data,index);
  const groups=[...new Set(data.papers.flatMap(p=>p.groups))].sort();for(const g of groups){const option=el("option",g);option.value=g;$("group").append(option)}
  saved=new Set([...saved].filter(id=>engine.byId.has(id)));saveStore();
  $("index-info").textContent=num(data.papers.length)+" real publication records across "+groups.length+" areas. Snapshot: "+data.collectedAt.slice(0,10)+".";
  $("status").textContent=num(data.papers.length)+" indexed papers · "+groups.length+" research areas · No sign-in required";
  query=new URL(location.href).searchParams.get("q")?.slice(0,200)||"";$("query").value=query;
  switchView(view);
 }catch(e){$("status").textContent="Could not load the research index. Please reload the page. "+e.message;$("status").setAttribute("role","alert")}
}
init();
