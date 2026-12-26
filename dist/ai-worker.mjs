/** Inference runs off the UI thread. Model artefacts are loaded on demand, not bundled. */
const CDN="https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.3/dist/transformers.min.js";
const EMBED={id:"Xenova/all-MiniLM-L6-v2",revision:"751bff37182d3f1213fa05d7196b954e230abad9"};
const SUMMARY={id:"Xenova/t5-small",revision:"4e0d91096b13cb313b43a14f35fdbb311a6d9728"};
let runtime,encoder,summarizer,queue=Promise.resolve();const cache=new Map();
async function model(kind,notify){
 if(kind==="embed"&&encoder)return encoder;if(kind==="summary"&&summarizer)return summarizer;
 try{
  runtime??=await import(CDN);runtime.env.allowLocalModels=false;runtime.env.allowRemoteModels=true;runtime.env.useBrowserCache=true;
  // One thread prevents cross-origin isolation from being required by the static host.
  runtime.env.backends.onnx.wasm.numThreads=1;
  const spec=kind==="embed"?EMBED:SUMMARY;
  const p=await runtime.pipeline(kind==="embed"?"feature-extraction":"summarization",spec.id,{revision:spec.revision,device:"wasm",dtype:"q8",progress_callback:x=>{if(x.status==="progress")notify("Downloading "+(kind==="embed"?"MiniLM":"T5")+" · "+Math.round(x.progress||0)+"%");else if(x.status==="initiate")notify("Loading "+(kind==="embed"?"MiniLM":"T5")+" model…")}});
  if(kind==="embed")encoder=p;else summarizer=p;return p;
 }catch(e){throw Error("Model could not load: "+e.message)}
}
async function embed(query,docs,notify){
 const p=await model("embed",notify);const pool={pooling:"mean",normalize:true};
 const q=await p(query,pool);const vectors=[];
 for(let i=0;i<docs.length;i+=6){
  const batch=docs.slice(i,i+6),missing=batch.filter(s=>!cache.has(s));
  if(missing.length){const arr=(await p(missing,pool)).tolist();for(let j=0;j<missing.length;j++)cache.set(missing[j],arr[j]);}
  for(const s of batch)vectors.push(cache.get(s));if(cache.size>600)while(cache.size>400)cache.delete(cache.keys().next().value);
  notify("Embedding "+Math.min(i+6,docs.length)+" / "+docs.length+" candidates…");
 }
 return {query:q.tolist()[0],vectors,model:EMBED.id};
}
async function summary(text,notify){
 const p=await model("summary",notify);notify("Generating an abstract-grounded summary…");
 // T5's context is bounded; truncate deliberately and disclose.
 const result=await p(text,{max_new_tokens:96,min_new_tokens:18,num_beams:2,do_sample:false,truncation:true});
 const value=result?.[0]?.summary_text?.trim();if(!value)throw Error("Model returned an empty summary.");
 return {text:value,model:SUMMARY.id};
}
self.onmessage=({data})=>{const {id,type,payload}=data;const progress=message=>self.postMessage({id,progress:message});queue=queue.then(async()=>{try{const result=type==="embed"?await embed(payload.query,payload.docs,progress):await summary(payload.text,progress);self.postMessage({id,result})}catch(e){self.postMessage({id,error:e.message||String(e)})}})};
