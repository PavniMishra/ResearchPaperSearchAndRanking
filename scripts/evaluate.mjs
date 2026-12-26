import fs from "node:fs";
import {performance} from "node:perf_hooks";
import {SearchEngine} from "../dist/search.mjs";
const read=name=>JSON.parse(fs.readFileSync(new URL(name,import.meta.url),"utf8"));
const data=read("../dist/data/papers.json"),index=read("../dist/data/index.json"),labels=read("../docs/qrels.json");
const engine=new SearchEngine(data,index),K=10;
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const round=x=>Math.round(x*1e6)/1e6;
const metric=(ids,relevant,k)=>{
 const grades=ids.slice(0,k).map(id=>relevant.has(id)?1:0);
 const dcg=grades.reduce((s,x,i)=>s+x/Math.log2(i+2),0);
 const ideal=Array.from({length:Math.min(relevant.size,k)},(_,i)=>1/Math.log2(i+2)).reduce((a,b)=>a+b,0);
 const first=grades.indexOf(1);
 return {recall:grades.reduce((a,b)=>a+b,0)/relevant.size,ndcg:ideal?dcg/ideal:0,mrr:first<0?0:1/(first+1)};
};
const methods={};
for(const q of labels.queries)for(const id of q.relevant)if(!engine.byId.has(id))throw Error("Judgment id missing: "+id);
for(const mode of ["keyword","semantic","hybrid"]){
 const rows=[],timings=[];
 for(const q of labels.queries){
  const rel=new Set(q.relevant),ids=engine.search(q.query,{mode}).slice(0,K).map(r=>r.paper.id);
  rows.push({query:q.query,known_relevant:q.relevant,retrieved:ids,...metric(ids,rel,K)});
  for(let i=0;i<6;i++){const t=performance.now();engine.search(q.query,{mode});if(i)timings.push(performance.now()-t)}
 }
 timings.sort((a,b)=>a-b);
 methods[mode]={recall_at_10:round(mean(rows.map(r=>r.recall))),ndcg_at_10:round(mean(rows.map(r=>r.ndcg))),mrr_at_10:round(mean(rows.map(r=>r.mrr))),median_ms:round(timings[Math.floor(timings.length/2)]),timed_queries:timings.length,details:rows}
}
const report={methodology:labels.method,scope:data.scope,papers:data.papers.length,queries:labels.queries.length,known_relevant_pairs:labels.queries.reduce((a,q)=>a+q.relevant.length,0),k:K,
 environment:{node:process.version,platform:process.platform,arch:process.arch},index_dimensions:index.dimensions,
 corpus_sha256:index.corpusSha256,methods};
fs.writeFileSync(new URL("../dist/data/evaluation.json",import.meta.url),JSON.stringify(report,null,2)+"\n");
console.log(JSON.stringify(Object.fromEntries(Object.entries(methods).map(([k,v])=>[k,{recall:v.recall_at_10,ndcg:v.ndcg_at_10,mrr:v.mrr_at_10,median_ms:v.median_ms}])),null,2));
