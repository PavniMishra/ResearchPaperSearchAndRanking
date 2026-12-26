/* Portable search engine used by both the website and benchmark. */
const defaultStop = "a an and are as at be been by for from has have how in into is it its of on or our over that the their these this to using via was were what when where which who will with without we you".split(" ");
const stop = new Set(defaultStop);
export const tokenize=s=>(String(s||"").toLowerCase().normalize("NFKD").replace(/[^\x00-\x7F]/g,"").match(/[a-z0-9]+/g)||[]).filter(w=>w.length>1&&!stop.has(w));
export const unique=a=>[...new Set(a)];
const decode=s=>new Int8Array(Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer);
const counts=a=>{const m=new Map();for(const w of a)m.set(w,(m.get(w)||0)+1);return m;};
function norm(x){let z=0;for(const v of x)z+=v*v;return Math.sqrt(z)}
export class SearchEngine{
 constructor(data,index){
  this.papers=data.papers; this.meta=data; this.index=index;this.dim=index.dimensions;
  if(index.paperIds.length!==this.papers.length||index.paperIds.some((id,i)=>id!==this.papers[i].id))throw Error("Corpus and index versions do not match.");
  this.terms=new Map(index.terms.map((t,i)=>[t,i]));
  this.projection=decode(index.projection);this.docs=decode(index.documents);
  if(this.projection.length!==index.terms.length*this.dim||this.docs.length!==this.papers.length*this.dim)throw Error("Invalid vector index dimensions");
  this.byId=new Map(this.papers.map((p,i)=>[p.id,i]));
  this.postings=new Map();
  this.lengths=new Float64Array(this.papers.length);this.norms=new Float64Array(this.papers.length);
  let total=0;
  for(let i=0;i<this.papers.length;i++){
   const p=this.papers[i],words=tokenize(p.title+" "+p.title+" "+p.topics.join(" ")),freq=counts(words);
   this.lengths[i]=words.length;total+=words.length;
   for(const [w,f] of freq){if(!this.postings.has(w))this.postings.set(w,[]);this.postings.get(w).push([i,f])}
   this.norms[i]=norm(this.docs.subarray(i*this.dim,(i+1)*this.dim))
  }
  this.avgLength=total/Math.max(1,this.papers.length);
 }
 filterIds(f={}){
  return this.papers.map((p,i)=>i).filter(i=>{
   const p=this.papers[i];
   return(!f.group||p.groups.includes(f.group))&&(!f.from||p.year>=f.from)&&(!f.to||p.year<=f.to)&&(!f.oa||p.openAccess)&&(!f.author||p.authors.some(a=>a.toLowerCase().includes(f.author.toLowerCase())));
  })
 }
 keyword(q,eligible){
  const scores=new Map();const N=this.papers.length;const allowed=new Set(eligible);
  for(const term of unique(tokenize(q))){
   const posting=this.postings.get(term);if(!posting)continue;
   const idf=Math.log(1+(N-posting.length+.5)/(posting.length+.5));
   for(const [i,tf] of posting){if(!allowed.has(i))continue;const len=this.lengths[i]/Math.max(1,this.avgLength);
    const score=idf*tf*2.2/(tf+1.2*(.25+.75*len));scores.set(i,(scores.get(i)||0)+score)
   }
  }
  return [...scores].sort((a,b)=>b[1]-a[1]||a[0]-b[0]);
 }
 queryVector(q){
  const v=new Float64Array(this.dim);
  for(const [term,tf] of counts(tokenize(q))){
   const t=this.terms.get(term);if(t===undefined)continue;
   const weight=(1+Math.log(tf))*this.index.idf[t];
   for(let k=0;k<this.dim;k++)v[k]+=weight*this.projection[t*this.dim+k];
  }
  return v;
 }
 similarity(v,i){
  const vn=norm(v),dn=this.norms[i];if(!vn||!dn)return 0;let dot=0;
  for(let k=0;k<this.dim;k++)dot+=v[k]*this.docs[i*this.dim+k];
  return dot/(vn*dn);
 }
 semantic(q,eligible){
  const v=this.queryVector(q),vn=norm(v);if(!vn)return [];
  const out=[];
  for(const i of eligible){const s=this.similarity(v,i);if(s>=.15)out.push([i,s])}
  return out.sort((a,b)=>b[1]-a[1]||a[0]-b[0])
 }
 search(q,{mode="hybrid",filters={},sort="relevance"}={}){
  if(!["hybrid","keyword","semantic"].includes(mode))throw Error("Unknown search mode.");
  const eligible=this.filterIds(filters);
  if(!String(q||"").trim()){
    return eligible.map(i=>({paper:this.papers[i],score:null,keywordRank:null,semanticRank:null})).sort((a,b)=>sort==="year"?b.paper.year-a.paper.year||b.paper.citations-a.paper.citations:b.paper.citations-a.paper.citations||b.paper.year-a.paper.year)
  }
  const kw=mode==="semantic"?[]:this.keyword(q,eligible);
  const sem=mode==="keyword"?[]:this.semantic(q,eligible);
  const ranked=new Map();
  for(const [entries,field] of [[kw,"keyword"],[sem,"semantic"]]){
   entries.forEach(([i,score],j)=>{
    const r=ranked.get(i)||{paper:this.papers[i],score:0,keywordRank:null,semanticRank:null};
    r.score+=mode==="hybrid"?1/(60+j+1):score;r[field+"Rank"]=j+1;ranked.set(i,r)
   })
  }
  const out=[...ranked.values()];
  return out.sort((a,b)=>((sort==="year"?b.paper.year-a.paper.year:sort==="citations"?b.paper.citations-a.paper.citations:0)||b.score-a.score||b.paper.year-a.paper.year||a.paper.id.localeCompare(b.paper.id)));
 }
 related(id,k=5){
  const i=this.byId.get(id);if(i===undefined)return [];
  const v=this.docs.subarray(i*this.dim,(i+1)*this.dim);
  return this.papers.map((p,j)=>({paper:p,score:j===i?-1:this.similarity(v,j)})).filter(x=>x.score>.15).sort((a,b)=>b.score-a.score).slice(0,k);
 }
}
export function citation(p){
 const author=p.authors.length?p.authors.slice(0,3).join(", ")+(p.authorCount>3?", et al.":""):"Unknown author";
 return `${author} (${p.year}). ${p.title}. ${p.venue?p.venue+". ":""}${p.doi||p.url}`
}
const bibEscape=s=>String(s||"").replace(/[{}\\%#&_$^~]/g,c=>"\\"+c);
export function bibtex(p){
 const fields=[["title",p.title],["author",p.authors.join(" and ")+(p.authorCount>p.authors.length?" and others":"")],["year",p.year],["journal",p.venue],["doi",(p.doi||"").replace(/^https:\/\/doi.org\//,"")],["url",p.url]].filter(([,v])=>v);
 return "@article{"+p.id+",\n"+fields.map(([k,v])=>"  "+k+" = {"+bibEscape(v)+"}").join(",\n")+"\n}";
}
export function ris(p){
 const esc=s=>String(s||"").replace(/[\r\n]+/g," ");
 return ["TY  - JOUR","TI  - "+esc(p.title),...p.authors.map(a=>"AU  - "+esc(a)),"PY  - "+p.year,...(p.venue?["JO  - "+esc(p.venue)]:[]),...(p.doi?["DO  - "+p.doi.replace(/^https:\/\/doi.org\//,"")]:[]),"UR  - "+p.url,"ER  - "].join("\n");
}
