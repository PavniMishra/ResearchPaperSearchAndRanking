/** Independent ranking over fetched candidates, for offline or live metadata. */
import {tokenize,unique} from "./search.mjs";
export const modelText=p=>[p.title,...(p.topics||[])].join(". ").slice(0,1400);
export function cosine(a,b){if(!a?.length||a.length!==b?.length)return 0;let x=0,y=0,z=0;for(let i=0;i<a.length;i++){x+=a[i]*b[i];y+=a[i]*a[i];z+=b[i]*b[i]}return y&&z?x/Math.sqrt(y*z):0}
export function bm25(query,papers){
 const words=papers.map(p=>tokenize(p.title+" "+p.title+" "+p.topics.join(" "))),avg=words.reduce((a,b)=>a+b.length,0)/Math.max(1,papers.length);
 const queryTerms=unique(tokenize(query)),df=new Map(queryTerms.map(t=>[t,words.filter(x=>x.includes(t)).length]));
 return words.map((w,i)=>({paper:papers[i],score:queryTerms.reduce((s,t)=>{const tf=w.filter(x=>x===t).length,d=df.get(t);return s+(tf?Math.log(1+(papers.length-d+.5)/(d+.5))*tf*2.2/(tf+1.2*(.25+.75*w.length/Math.max(1,avg))):0)},0)})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.paper.id.localeCompare(b.paper.id))
}
export function lsa(query,papers,engine){const v=engine.queryVector(query);return papers.map(p=>({paper:p,score:cosine(v,engine.queryVector(modelText(p)))})).filter(r=>r.score>=.15).sort((a,b)=>b.score-a.score||a.paper.id.localeCompare(b.paper.id))}
export function fuse(lists){const records=new Map();for(const [name,list] of lists){list.forEach((r,i)=>{const row=records.get(r.paper.id)||{paper:r.paper,score:0};row[name+"Rank"]=i+1;row.score+=1/(61+i);records.set(r.paper.id,row)})}return [...records.values()].sort((a,b)=>b.score-a.score||a.paper.id.localeCompare(b.paper.id))}
export function sortRows(rows,sort){return [...rows].sort((a,b)=>(sort==="year"?b.paper.year-a.paper.year:sort==="citations"?b.paper.citations-a.paper.citations:0)||b.score-a.score||a.paper.id.localeCompare(b.paper.id))}
export function classicalRank(query,papers,engine,mode,sort="relevance"){
 const k=()=>bm25(query,papers).map((r,i)=>({...r,keywordRank:i+1}));
 const s=()=>lsa(query,papers,engine).map((r,i)=>({...r,semanticRank:i+1}));
 const rows=mode==="semantic"?s():mode==="hybrid"?fuse([["keyword",k()],["semantic",s()]]):k();
 return sortRows(rows,sort);
}
export function neuralRank(papers,queryVector,docVectors){if(docVectors.length!==papers.length)throw Error("Model vector count mismatch.");return papers.map((paper,i)=>({paper,score:cosine(queryVector,docVectors[i])})).sort((a,b)=>b.score-a.score||a.paper.id.localeCompare(b.paper.id)).map((r,i)=>({...r,neuralRank:i+1}))}
export function neuralCandidates(engine,query,filters,limit=40){
 const k=engine.search(query,{mode:"keyword",filters}).map(r=>r.paper),s=engine.search(query,{mode:"semantic",filters}).map(r=>r.paper);
 const out=new Map();for(const p of [...k.slice(0,limit/2),...s.slice(0,limit/2),...k,...s]){out.set(p.id,p);if(out.size===limit)break}
 return [...out.values()];
}
