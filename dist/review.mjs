/** Human-reviewed judgments. Never count generated labels as real reviewer data. */
export const REVIEW_QUERIES=[
 "retrieval augmented generation evaluation","hallucination detection in language models","privacy in federated learning","adversarial robustness of vision transformers","low resource machine translation","time series demand forecasting","graph neural network fraud detection","energy efficient machine learning","explainable medical image classification","fairness in recommendation systems","multilingual information retrieval","traffic prediction spatiotemporal graphs","edge inference model compression","data poisoning detection","uncertainty calibration neural networks","document summarization factuality","cross domain recommendation","anomaly detection in sensor streams","continual learning catastrophic forgetting","multimodal retrieval","contrastive learning for images","citation recommendation","few shot domain adaptation","sustainable food supply chain optimization"];
export function judgment({query,paperId,title,url,rank,mode,relevance,fidelity=null,reviewer,summaryReviewed=false}){
 if(!query?.trim()||!paperId||!title||![0,1,2,3].includes(relevance)||!Number.isInteger(rank)||rank<1)throw Error("Complete the relevance review.");
 if(!/^[A-Za-z0-9_-]{3,24}$/.test(reviewer??""))throw Error("Use a pseudonymous reviewer code (3–24 characters; no name).");
 if(fidelity!==null&&(!summaryReviewed||!["supported","partly_supported","unsupported","unclear"].includes(fidelity)))throw Error("Review the actual source abstract and generated summary before judging fidelity.");
 return {schema:1,query:query.trim().slice(0,200),paperId,title,url,rank,mode,relevance,fidelity,reviewer,summaryReviewed:Boolean(summaryReviewed),recordedAt:new Date().toISOString(),provenance:"human_review_unverified"};
}
export function summarizeJudgments(rows){
 const latest=new Map();for(const r of rows)if(r.provenance==="human_review_unverified")latest.set(JSON.stringify([r.reviewer,r.query,r.paperId,r.mode]),r);
 const a=[...latest.values()], rated=a.filter(r=>r.fidelity!==null), groups=new Map();
 for(const r of a){const k=JSON.stringify([r.reviewer,r.query,r.mode]);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r)}
 // Report judged precision only, never pretend unjudged results are irrelevant.
 const byMode={};for(const rs of groups.values()){const top=rs.filter(r=>r.rank<=10),key=rs[0].mode;if(!top.length)continue;const m=byMode[key]??={judged:0,relevant:0,queryReviewerPairs:0};m.judged+=top.length;m.relevant+=top.filter(r=>r.relevance>=2).length;m.queryReviewerPairs++}
 for(const m of Object.values(byMode))m.judgedPrecision=m.relevant/m.judged;
 return {judgments:a.length,reviewers:new Set(a.map(r=>r.reviewer)).size,queries:new Set(a.map(r=>r.query)).size,summaryReviews:rated.length,supported:rated.filter(r=>r.fidelity==="supported").length,byMode};
}
