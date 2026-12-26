let worker,serial=0;const pending=new Map();
function start(){
 if(worker)return worker;
 worker=new Worker(new URL("./ai-worker.mjs",import.meta.url),{type:"module"});
 worker.onmessage=({data})=>{const p=pending.get(data.id);if(!p)return;if(data.progress){p.progress?.(data.progress);return}pending.delete(data.id);clearTimeout(p.timer);data.error?p.reject(Error(data.error)):p.resolve(data.result)};
 worker.onerror=e=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error(e.message||"Model worker failed."))}pending.clear();worker?.terminate();worker=undefined};
 return worker;
}
export function infer(type,payload,progress){return new Promise((resolve,reject)=>{try{const w=start(),id=++serial;const timer=setTimeout(()=>{if(!pending.has(id))return;for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error("Model inference timed out. Try again on a faster connection or device."))}pending.clear();worker?.terminate();worker=undefined},240000);pending.set(id,{resolve,reject,progress,timer});w.postMessage({id,type,payload})}catch(e){reject(e)}})}
