/** Bounded corpus coverage signals, not claims of novelty in the literature. */
const norm = value => String(value ?? "").trim().replace(/\s+/g," ").toLowerCase();
export function findGaps(rows, {limit=120,minSupport=2,maxResults=8}={}){
 const papers=[],seen=new Set();
 for(const row of rows.slice(0,limit)){const p=row.paper??row;if(!p.id||seen.has(p.id))continue;seen.add(p.id);papers.push(p)}
 const index=new Map(), labels=new Map();let annotated=0;
 for(const p of papers){const topics=new Set((p.topics||[]).map(norm).filter(Boolean));if(topics.size)annotated++;
  for(const raw of p.topics||[]){const k=norm(raw);if(k&&!labels.has(k))labels.set(k,String(raw).trim())}
  for(const t of topics){if(!index.has(t))index.set(t,new Set());index.get(t).add(p.id)}
 }
 const candidates=[...index].filter(([,ids])=>ids.size>=minSupport).sort((a,b)=>b[1].size-a[1].size||a[0].localeCompare(b[0])).slice(0,30);
 const gaps=[];
 if(annotated>=5)for(let i=0;i<candidates.length;i++)for(let j=i+1;j<candidates.length;j++){
  const [a,A]=candidates[i],[b,B]=candidates[j],joint=[...A].filter(id=>B.has(id)),expected=A.size*B.size/annotated;
  if(expected<1||joint.length>=expected*.6)continue;
  const evidence=(ids,other)=>papers.filter(p=>ids.has(p.id)&&!other.has(p.id)).slice(0,3).map(({id,title,url,year})=>({id,title,url,year}));
  gaps.push({topics:[labels.get(a),labels.get(b)],support:[A.size,B.size],joint:joint.length,expected,score:expected-joint.length,examples:[evidence(A,B),evidence(B,A)],query:labels.get(a)+" "+labels.get(b)});
 }
 gaps.sort((a,b)=>b.score-a.score||a.query.localeCompare(b.query));
 return {sampleSize:papers.length,annotated,gaps:gaps.slice(0,maxResults)};
}
