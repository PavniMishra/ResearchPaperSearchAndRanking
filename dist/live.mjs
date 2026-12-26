/** Live scholarly metadata adapters. No API key, no full-text scraping, no persistent abstracts. */
export const PAGE_SIZE=40, MAX_LIVE=120;
const OPEN="https://api.openalex.org", CROSS="https://api.crossref.org";
const str=(x,max=500)=>String(x??"").replace(/\s+/g," ").trim().slice(0,max);
export function httpsUrl(value){try{const u=new URL(value);return u.protocol==="https:"&&!u.username&&!u.password?u.href:null}catch{return null}}
export function normalizeDoi(s){const raw=str(s,300).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,"");return /^10\.\d{4,9}\/\S+$/i.test(raw)?"https://doi.org/"+raw:null}
const int=(v,fallback=0)=>Number.isFinite(Number(v))?Math.max(0,Math.floor(Number(v))):fallback;
const cleanTitle=x=>str(x,400);
export function openalexRecord(w){
 const id=String(w?.id||"").split("/").at(-1);if(!/^W\d+$/.test(id)||w.is_retracted||!w.display_name||!w.publication_year)return null;
 const authors=(w.authorships||[]).map(x=>str(x.author?.display_name,120)).filter(Boolean),loc=w.primary_location||{},oa=w.open_access||{},doi=normalizeDoi(w.doi);
 return {id,title:cleanTitle(w.display_name),authors:authors.slice(0,15),authorCount:authors.length,year:int(w.publication_year),venue:str(loc.source?.display_name||loc.raw_source_name,200),doi,url:doi||httpsUrl(loc.landing_page_url)||"https://openalex.org/"+id,openAccess:!!oa.is_oa,oaUrl:oa.is_oa?httpsUrl(oa.oa_url):null,citations:int(w.cited_by_count),topics:(w.topics||[]).map(x=>str(x.display_name,150)).filter(Boolean).slice(0,5),type:str(w.type,40),groups:[],source:"OpenAlex"};
}
export function crossrefRecord(w){
 const doi=normalizeDoi(w?.DOI),title=cleanTitle(w?.title?.[0]);const year=int((w?.published||w?.issued||w?.["published-print"]||w?.["published-online"])?.["date-parts"]?.[0]?.[0]);
 if(!doi||!title||!year||["retraction","withdrawal"].some(t=>w.type===t||w?.["update-to"]?.some(x=>x.type===t)))return null;
 const authors=(w.author||[]).map(x=>str([x.given,x.family].filter(Boolean).join(" ")||x.name,120)).filter(Boolean);
 return {id:"crossref:"+doi.slice(16).toLowerCase(),title,authors:authors.slice(0,15),authorCount:authors.length,year,venue:str(w["container-title"]?.[0],200),doi,url:doi,openAccess:false,oaUrl:null,citations:int(w["is-referenced-by-count"]),topics:[],type:w.type==="posted-content"?"preprint":str(w.type,40),groups:[],source:"Crossref"};
}
export function dedupe(records){const ids=new Set(),dois=new Set(),out=[];for(const p of records){if(!p||ids.has(p.id)||p.doi&&dois.has(p.doi.toLowerCase()))continue;ids.add(p.id);if(p.doi)dois.add(p.doi.toLowerCase());out.push(p)}return out}
const OPEN_FIELDS="id,display_name,publication_year,authorships,primary_location,doi,topics,cited_by_count,open_access,type,is_retracted";
const CROSS_FIELDS="DOI,title,author,published,issued,container-title,type,is-referenced-by-count,update-to";
export function liveUrl(provider,query,filters={},page=1){
 const q=str(query,200); if(!q)throw Error("Enter a search query.");
 if(provider==="OpenAlex"){
  const u=new URL(OPEN+"/works");u.searchParams.set("search",q);u.searchParams.set("per-page",String(PAGE_SIZE));u.searchParams.set("page",String(page));u.searchParams.set("select",OPEN_FIELDS);
  const f=["is_retracted:false","type:article|preprint"];if(filters.from)f.push("from_publication_date:"+filters.from+"-01-01");if(filters.to)f.push("to_publication_date:"+filters.to+"-12-31");if(filters.oa)f.push("is_oa:true");u.searchParams.set("filter",f.join(","));return u.href;
 }
 if(provider!=="Crossref")throw Error("Unknown source.");
 const u=new URL(CROSS+"/works");u.searchParams.set("query.bibliographic",q);u.searchParams.set("rows",String(PAGE_SIZE));u.searchParams.set("offset",String((page-1)*PAGE_SIZE));u.searchParams.set("select",CROSS_FIELDS);
 const f=[];if(filters.from)f.push("from-pub-date:"+filters.from+"-01-01");if(filters.to)f.push("until-pub-date:"+filters.to+"-12-31");if(f.length)u.searchParams.set("filter",f.join(","));return u.href;
}
async function getJson(url,{signal,fetcher=fetch,timeout=18000}={}){
 const timer=AbortSignal.timeout(timeout);const r=await fetcher(url,{signal:signal?AbortSignal.any([signal,timer]):timer,headers:{Accept:"application/json"}});if(!r.ok)throw Error("Source returned HTTP "+r.status);return r.json();
}
export async function liveSearch(query,filters={},page=1,{signal,fetcher=fetch,provider}={}){
 const providers=provider?[provider]:["OpenAlex","Crossref"];let errors=[];
 for(const src of providers){
  try{
   if(src==="Crossref"&&filters.oa)throw Error("Open access cannot be verified from Crossref metadata.");
   const d=await getJson(liveUrl(src,query,filters,page),{signal,fetcher});
   const raw=src==="OpenAlex"?d.results:d.message?.items;
   if(!Array.isArray(raw))throw Error("Unexpected source response.");
   const records=dedupe(raw.map(src==="OpenAlex"?openalexRecord:crossrefRecord));
   return {provider:src,records,total:int(src==="OpenAlex"?d.meta?.count:d.message?.["total-results"]),page,hasMore:raw.length===PAGE_SIZE&&page*PAGE_SIZE<MAX_LIVE,fallback:errors.length>0,fetchedAt:new Date().toISOString()};
  }catch(e){if(signal?.aborted)throw e;errors.push(src+": "+e.message)}
 }throw Error(errors.join("; "));
}
export function filterLive(p,f={}){return(!f.from||p.year>=f.from)&&(!f.to||p.year<=f.to)&&(!f.oa||p.openAccess)&&(!f.author||p.authors.some(a=>a.toLowerCase().includes(f.author.toLowerCase())))}
export function abstractFromIndex(index){
 if(!index||typeof index!=="object"||Array.isArray(index))return "";
 const positions=new Map();for(const [word,arr] of Object.entries(index)){if(!Array.isArray(arr))continue;for(const n of arr)if(Number.isInteger(n)&&n>=0&&n<3500)positions.set(n,str(word,120))}
 return [...positions.entries()].sort((a,b)=>a[0]-b[0]).map(x=>x[1]).join(" ").slice(0,16000);
}
export function stripMarkup(s){return str(String(s||"").replace(/<[^>]*>/g," ").replace(/&(?:amp|lt|gt|quot|apos|nbsp);/g,x=>({"&amp;":"&","&lt;":"<","&gt;":">","&quot;":'"',"&apos;":"'","&nbsp;":" "})[x]),16000)}
export async function getAbstract(p,{signal,fetcher=fetch}={}){
 const errs=[];if(/^W\d+$/.test(p.id)){
  try{const d=await getJson(OPEN+"/works/"+p.id+"?select=id,abstract_inverted_index,is_retracted",{signal,fetcher});if(d.is_retracted)throw Error("Source now flags this work as retracted.");const text=abstractFromIndex(d.abstract_inverted_index);if(text.length>=80)return {text,provider:"OpenAlex",url:"https://openalex.org/"+p.id}}catch(e){if(signal?.aborted||e.message.includes("retracted"))throw e;errs.push(e.message)}
 }
 if(p.doi){
  try{const doi=normalizeDoi(p.doi);if(!doi)throw Error("Invalid DOI");const d=await getJson(CROSS+"/works/"+encodeURIComponent(doi.slice(16)),{signal,fetcher});const text=stripMarkup(d.message?.abstract);if(text.length>=80)return {text,provider:"Crossref",url:doi}}catch(e){if(signal?.aborted)throw e;errs.push(e.message)}
 }
 if(errs.length)throw Error("No accessible abstract was retrieved. "+errs.join("; "));
 return null;
}
