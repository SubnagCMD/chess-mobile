// Independent training heuristics, not Chess.com proprietary rating/model.
import {Chess} from './vendor/chess-1.4.0.js';
import {openingBook} from './openings.js?v=3.3.0';
export const categories=['Brilliant','Great','Tricky','Best','Excellent','Good','Book','Forced','Inaccuracy','Mistake','Miss','Blunder'];
export const colors=['#20d5ef','#4285ed','#9333ea','#81b64c','#4ade80','#a3a3a3','#96734e','#78818c','#eab308','#f97316','#e85b35','#ef4444'];
export const symbols=['!!','!','!?','★','✓','✓','▤','→','?!','?','×','??'];
export const reasons={Brilliant:'Проверенная жертва с компенсацией',Great:'Критический ход: альтернативы существенно хуже',Tricky:'Неочевидная тактическая угроза, трудная для ответа',Best:'Первый вариант Stockfish',Excellent:'Почти равен лучшему',Good:'Небольшая потеря ожидаемого результата',Book:'Позиция и ход известны дебютной базе',Forced:'Единственный легальный ход',Inaccuracy:'Небольшое ухудшение позиции',Mistake:'Существенное ухудшение',Miss:'Упущена возможность получить выигранную позицию',Blunder:'Критическая потеря ожидаемого результата'};
const val={p:1,n:3,b:3,r:5,q:9,k:0};
const uci=m=>m.from+m.to+(m.promotion||'');
const move=(b,u)=>b.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});
const material=(b,c)=>b.board().flat().reduce((n,p)=>n+(p?val[p.type]*(p.color===c?1:-1):0),0);
export function expected(line,elo=1800){
 if(line?.mate!=null)return line.mate>0?1:0;
 if(line?.draw)return .5;
 const scale=350+Math.max(-100,Math.min(180,(1800-elo)*.12));
 return 1/(1+Math.exp(-(line?.cp||0)/scale));
}
export function bookEntry(fen,u){return openingBook[fen.split(' ').slice(0,4).join(' ')]?.[u]||null;}
const factsCache=new Map();
export function facts(fen,u){
 const key=fen+'|'+u;if(factsCache.has(key))return factsCache.get(key);
 const b=new Chess(fen),legal=b.moves().length,c=b.turn(),initial=material(b,c);
 const before=new Chess(fen);
 const m=move(b,u),enemy=b.turn(),replies=b.moves({verbose:true});
 const offered=[];
 for(const r of replies){if(!r.captured||val[r.captured]<3)continue;
   const t=new Chess(b.fen());t.move(r);if(initial-material(t,c)<1.8)continue;
   // Exclude immediate material recovery (ordinary capture/exchange).
   if(t.moves({verbose:true}).some(x=>x.captured&&val[x.captured]>=initial-material(t,c)-.5))continue;
   // A new offer, not simply an already hanging piece left en prise.
   if(r.to!==m.to&&before.attackers(r.to,enemy).includes(r.from))continue;
   offered.push(uci(r));
 }
 const targets=b.board().flat().filter(p=>p&&p.color===enemy&&p.type!=='p'&&b.attackers(p.square,c).includes(m.to)&&(!before.get(p.square)||!before.attackers(p.square,c).includes(m.from)));
 const fork=targets.filter(p=>p.type==='k'||val[p.type]>=3).length>=2;
 const mateThreat=b.isCheckmate(); // immediate mate is not a Tricky threat
 const out={legal,book:bookEntry(fen,u),offered,force:b.isCheck(),fork,retreat:!m.captured&&((c==='w'&&+m.to[1]<+m.from[1])||(c==='b'&&+m.to[1]>+m.from[1])),capture:!!m.captured,mateThreat};
 factsCache.set(key,out);if(factsCache.size>256)factsCache.delete(factsCache.keys().next().value);return out;
}
export function grade(fen,lines,played,{elo=1800,verified=false,accepted=false,acceptedRoot,policy,replyPolicy,defenseGap=0,defenseMove,previousError=false}={}){
 const best=lines[0];if(!best||!played)return null;
 const u=played.pv[0],f=facts(fen,u),e=expected(played,elo),b=expected(best,elo),loss=Math.max(0,b-e);
 const same=best.pv[0]===u,alt=lines.find(x=>x.pv[0]!==u), comparable=!!alt&&Math.abs(alt.depth-played.depth)<=2;
 const gap=comparable?e-expected(alt,elo):0,near=loss<=.02;
 let category=same?'Best':loss<.02?'Excellent':loss<.05?'Good':loss<.10?'Inaccuracy':loss<.20?'Mistake':'Blunder';
 if(f.legal===1)category='Forced';
 else if(verified&&accepted&&f.offered.length&&near&&e>=.48&&comparable&&expected(alt,elo)<.94)category='Brilliant';
 else if(verified&&same&&comparable&&gap>=.15&&e>=.35&&expected(alt,elo)<.85)category='Great';
 else if(f.book&&loss<.10&&played.mate==null)category='Book';
 else if(verified&&['Good','Inaccuracy'].includes(category)&&!f.retreat&&!f.capture&&!f.mateThreat&&(f.offered.length||f.fork||f.force)&&policy!=null&&policy<=.15&&replyPolicy!=null&&replyPolicy<=.35&&defenseGap>=.12){
 const bf=facts(fen,best.pv[0]);if(!(f.fork&&bf.fork||f.force&&bf.force||f.offered.length&&bf.offered.length))category='Tricky';
 }else if(previousError&&b>=.75&&e<.60&&loss>=.15)category='Miss';
 // Losing a proven mate to a draw/loss must never become a book move.
 if(f.legal>1&&best.mate>0&&played.mate==null&&loss>=.2&&!['Miss','Tricky'].includes(category))category='Blunder';
 const special=category==='Brilliant'||category==='Great'||category==='Tricky';
 let reason=category==='Book'?reasons.Book+(f.book[1]?' · '+f.book.join(' · '):' · '+f.book[0]):reasons[category];
 if(category==='Brilliant'&&acceptedRoot)reason+=' · проверен ответ '+acceptedRoot;
 if(category==='Great')reason+=' · разница с альтернативой '+Math.round(gap*100)+' п.п.';
 if(category==='Tricky'&&defenseMove)reason+=' · трудный ответ '+defenseMove+' (Maia '+Math.round(replyPolicy*100)+'%)';
 return {category,reason,verified:verified||category==='Forced'||category==='Book',special,loss,needsDeep:!verified&&f.legal>1&&((near&&f.offered.length>0&&e>=.45)||(same&&comparable&&gap>=.12)||(['Good','Inaccuracy'].includes(category)&&!f.retreat&&!f.capture&&(f.fork||f.force||f.offered.length)))};
}
export function acceptanceRoots(fen,u){return facts(fen,u).offered;}
