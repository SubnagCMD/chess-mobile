// Dedicated module worker keeps ONNX loading/inference off the board's UI thread.
import { Maia3 } from './maia/lib/index.web.js';
let model=null, currentThreads=0, queue=Promise.resolve();
async function predict({id,fen,elo,priorFens,threads}){
  try{
    if(!model||currentThreads!==threads){
      if(model)await model.close();
      currentThreads=threads;
      const next=new Maia3({variant:'5m',url:new URL('./maia/maia3_5m.onnx',import.meta.url).href,wasmPaths:new URL('./maia/',import.meta.url).href,numThreads:threads,topK:0});
      try{await next.load();model=next;}catch(e){model=null;throw e;}
    }
    const result=await model.predict({fen,priorFens,selfElo:elo,oppoElo:elo,topK:0});
    self.postMessage({id,moves:[...result.moves]});
  }catch(e){self.postMessage({id,error:e?.message||String(e)});}
}
self.onmessage=({data})=>{queue=queue.then(()=>predict(data)).catch(()=>{});};
