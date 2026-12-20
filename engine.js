// UCI worker with progressive results and cooperative cancellation.
const workerURL = new URL('./vendor/stockfish-18/stockfish-18-lite-single.js', import.meta.url);
const PV = /\bdepth (\d+).*?\bmultipv (\d+).*?\bscore (cp|mate) (-?\d+).*?\bpv (.+)/;
const field = (line, name) => Number(line.match(new RegExp('\\b'+name+' (\\d+)'))?.[1] || 0);
export class Engine {
  worker = null;
  pending = null;
  queued = null;
  hash = 32;
  activeHash = null;
  idleSince=0;
  releaseIdle(maxAge=45000){if(!this.pending&&!this.queued&&this.worker&&performance.now()-this.idleSince>=maxAge){this.worker.terminate();this.worker=null;this.activeHash=null;return true;}return false;}
  constructor(options={}) { this.hash = options.hash || 32; }
  setHash(value) {this.hash = Math.max(8, Math.min(128, Number(value)||32));}
  _settle(r, error, result) {
    if (r.settled) return;
    r.settled = true;
    clearTimeout(r.emitTimer);
    if (error) r.reject(error); else r.resolve(result);
  }
  _reset(error) {
    const r=this.pending;
    this.pending=null;
    if(r){clearTimeout(r.timer);this._settle(r,error);}
    this.worker?.terminate(); this.worker=null; this.activeHash=null;
    this._next();
  }
  cancel(error = new Error('cancelled')) {
    if(this.queued){this._settle(this.queued,error);this.queued=null;}
    const r=this.pending;
    if(!r || r.cancelled)return;
    r.cancelled=true;this._settle(r,error);
    clearTimeout(r.timer);
    // Don't recreate WASM for every position. Drain the previous bestmove.
    if(r.phase==='search') this.worker.postMessage('stop');
    r.timer=setTimeout(()=>this._reset(error),1500);
  }
  search(fen, count, ms, depth, root='', startupMs=25000, options={}) {
    this.cancel();
    return new Promise((resolve,reject)=>{
      this.queued={resolve,reject,fen,count,ms,depth,root,startupMs,onUpdate:options.onUpdate,
        hash:options.hash||this.hash,lines:new Map(),stats:{depth:0,nps:0,nodes:0,time:0},lastEmit:0};
      this._next();
    });
  }
  _next() {
    if(this.pending||!this.queued)return;
    const r=this.pending=this.queued;this.queued=null;
    const fresh=!this.worker;
    if(fresh) {
      try{
        const worker=new Worker(workerURL);this.worker=worker;
        worker.onmessage=({data})=>{if(this.worker===worker)for(const raw of String(data).split('\n'))this.message(raw.trim());};
        worker.onerror=()=>{if(this.worker===worker)this._reset(new Error('Stockfish worker failed'));};
      }catch(e){this._reset(e);return;}
    }
    r.phase=fresh?'uci':'ready';
    r.timer=setTimeout(()=>this._reset(new Error('Stockfish startup timed out')),r.startupMs);
    if(fresh)this.worker.postMessage('uci');
    else this._ready(r);
  }
  _ready(r) {
    r.phase='ready';
    if(this.activeHash!==r.hash){this.worker.postMessage('setoption name Hash value '+r.hash);this.activeHash=r.hash;}
    this.worker.postMessage('isready');
  }
  _lines(r) {
    return [...r.lines].sort(([a],[b])=>a-b).map(([,x])=>({...x,pv:[...x.pv]}));
  }
  _emit(r, final=false) {
    if(r.cancelled||!r.onUpdate||!r.lines.size)return;
    if(final){clearTimeout(r.emitTimer);r.emitTimer=null;}
    const emit=()=>{r.emitTimer=null;if(r.cancelled||this.pending!==r)return;r.lastEmit=performance.now();
      try{r.onUpdate(this._lines(r),{...r.stats,final});}catch(e){console.error('Analysis update:',e);}
    };
    const delay=90-(performance.now()-r.lastEmit);
    if(final||delay<=0){clearTimeout(r.emitTimer);emit();}else if(!r.emitTimer)r.emitTimer=setTimeout(emit,delay);
  }
  _finish(r) {
    clearTimeout(r.timer);clearTimeout(r.emitTimer);
    if(!r.cancelled){this._emit(r,true);this._settle(r,null,this._lines(r));}
    this.pending=null;this.idleSince=performance.now();this._next();
  }
  message(line) {
    const r=this.pending;if(!r)return;
    if(line==='uciok'&&r.phase==='uci'){this._ready(r);return;}
    if(line==='readyok'&&r.phase==='ready'){
      if(r.cancelled){this._finish(r);return;}
      r.phase='search';clearTimeout(r.timer);
      r.timer=setTimeout(()=>this._reset(new Error('Stockfish search timed out')),r.ms+3000);
      this.worker.postMessage('setoption name MultiPV value '+r.count);
      this.worker.postMessage('position fen '+r.fen);
      this.worker.postMessage('go movetime '+r.ms+' depth '+r.depth+(r.root?' searchmoves '+r.root:''));
      return;
    }
    if(r.phase!=='search')return;
    if(line.startsWith('bestmove ')){this._finish(r);return;}
    if(r.cancelled)return;
    const m=line.match(PV);
    if(m&&!/\b(?:upperbound|lowerbound)\b/.test(line)){
      const [,depth,index,type,value,pv]=m, mate=type==='mate'?Number(value):null;
      const stats={depth:Number(depth),nps:field(line,'nps'),nodes:field(line,'nodes'),time:field(line,'time')};
      r.lines.set(Number(index),{...stats,mate,cp:mate===null?Number(value):Math.sign(mate)*100000,pv:pv.trim().split(/\s+/)});
      if(Number(depth)>=r.stats.depth)r.stats=stats;
      this._emit(r);
    }
  }
}
