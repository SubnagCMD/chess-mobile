import { Chess } from './vendor/chess-1.4.0.js';
export function installMaiaReview(getGame) {
 const $=id=>document.getElementById(id);
 let model, busy=false;
 const out=$('maia-result');
 $('maia-elo').oninput=()=> $('maia-elo-value').textContent=$('maia-elo').value;
 $('maia-review').onclick=async()=>{
  if(busy)return;
  const game=getGame();
  if(!game.isGameOver()){out.textContent='Maia доступна после завершения партии.';return;}
  const history=game.history({verbose:true});
  if(!history.length){out.textContent='Нет ходов для разбора.';return;}
  const ply=Math.max(1,Math.min(history.length,Number($('maia-ply').value)||history.length));
  const elo=Number($('maia-elo').value), move=history[ply-1], snapshot=game.pgn();
  busy=true; $('maia-review').disabled=true;
  try {
   out.textContent='Загрузка Maia 3…';
   if(!model){const {Maia3}=await import('./maia/lib/index.web.js'); const candidate=new Maia3({variant:'5m',url:new URL('./maia/maia3_5m.onnx',import.meta.url).href,wasmPaths:new URL('./maia/',import.meta.url).href,numThreads:1,topK:0}); await candidate.load();model=candidate;}
   const result=await model.predict({fen:move.before,priorFens:history.slice(Math.max(0,ply-9),ply-1).map(m=>m.before),selfElo:elo,oppoElo:elo,topK:0});
   if(getGame().pgn()!==snapshot||!getGame().isGameOver()){out.textContent='Партия изменилась.';return;}
   const board=new Chess(move.before), ranked=[...result.moves].sort((a,b)=>b[1]-a[1]).slice(0,4);
   out.replaceChildren(); const title=document.createElement('p');title.textContent=`Полуход ${ply}: сыграно ${move.san} · Elo ${elo}`;out.append(title);
   const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 320 320');svg.style.width='100%';svg.style.maxWidth='320px';
   const ns=svg.namespaceURI;const el=(tag,attrs)=>{const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);return e;};
   const files='abcdefgh';const xy=s=>[files.indexOf(s[0])*40+20,(8-Number(s[1]))*40+20];
   for(let r=0;r<8;r++)for(let c=0;c<8;c++){svg.append(el('rect',{x:c*40,y:r*40,width:40,height:40,fill:(r+c)%2?'#779556':'#ebecd0'}));const p=board.get(files[c]+(8-r));if(p){const img=el('image',{x:c*40,y:r*40,width:40,height:40,href:`./assets/${p.color}${p.type}.svg`});svg.append(img);}}
   ranked.forEach(([u,p],i)=>{const [x,y]=xy(u.slice(0,2)),[a,b]=xy(u.slice(2,4));const angle=Math.atan2(b-y,a-x),color=i===0?'#9c55ef':'#f59e0b';svg.append(el('line',{x1:x,y1:y,x2:a-9*Math.cos(angle),y2:b-9*Math.sin(angle),stroke:color,'stroke-width':5,opacity:.85,'stroke-linecap':'round'}));svg.append(el('polygon',{points:`${a},${b} ${a-12*Math.cos(angle-.5)},${b-12*Math.sin(angle-.5)} ${a-12*Math.cos(angle+.5)},${b-12*Math.sin(angle+.5)}`,fill:color}));});out.append(svg);
   for(const [u,p] of ranked){const row=document.createElement('p');row.textContent=`${u} — ${(p*100).toFixed(1)}%`;out.append(row);}
  }catch(e){out.textContent='Ошибка Maia: '+e.message;console.error(e);}finally{busy=false;$('maia-review').disabled=false;}
 };
}
