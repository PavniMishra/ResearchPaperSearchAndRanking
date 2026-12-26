/** Known-item evaluation on identical local shortlists, not a full-corpus neural recall claim. */
import {bm25,lsa,fuse,neuralRank,neuralCandidates,modelText} from "./rank.mjs";
export function metrics(ids,relevant,k=10){const r=new Set(relevant),g=ids.slice(0,k).map(id=>Number(r.has(id)));const hits=g.reduce((a,b)=>a+b,0),dcg=g.reduce((a,b,i)=>a+b/Math.log2(i+2),0),ideal=Array.from({length:Math.min(r.size,k)},(_,i)=>1/Math.log2(i+2)).reduce((a,b)=>a+b,0),first=g.indexOf(1);return {recall:r.size?hits/r.size:0,ndcg:ideal?dcg/ideal:0,mrr:first<0?0:1/(first+1)}}
export async function evaluateShortlist(engine,labels,embed,notify=()=>{}){
 const keys=["BM25","LSA","BM25 + LSA","MiniLM","BM25 + MiniLM"],methods=Object.fromEntries(keys.map(k=>[k,[]]));let i=0;
 for(const q of labels){const docs=neuralCandidates(engine,q.query,{},40);notify("Query "+(i+1)+" / "+labels.length);const v=await embed(q.query,docs.map(modelText),x=>notify("Query "+(i+1)+" / "+labels.length+" · "+x));const kw=bm25(q.query,docs),sem=lsa(q.query,docs,engine),nn=neuralRank(docs,v.query,v.vectors);const all=[kw,sem,fuse([["keyword",kw],["semantic",sem]]),nn,fuse([["keyword",kw],["neural",nn]])];
  all.forEach((rows,j)=>methods[keys[j]].push(metrics(rows.map(x=>x.paper.id),q.known_relevant)));i++;
 }
 return {queries:labels.length,limit:40,methods:Object.fromEntries(keys.map(k=>[k,Object.fromEntries(["recall","ndcg","mrr"].map(m=>[m,methods[k].reduce((a,b)=>a+b[m],0)/labels.length]))]))};
}
