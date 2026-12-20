// Chess-only personality selector. Maia policy supplies human likelihood; Stockfish
// constrains tactical choices. No engine score at finite depth is an absolute guarantee.
import {Chess} from './vendor/chess-1.4.0.js';
import {describeMove} from './tactics.js?v=3.0.0';
import {facts,grade,expected} from './grades.js?v=3.3.0';
export const moveId=m=>m.from+m.to+(m.promotion||'');
const score=x=>x.mate!==null&&x.mate!==undefined?(x.mate>0?100000-Math.abs(x.mate): -100000+Math.abs(x.mate)):x.cp;
export function terminalLine(fen,u){
  const b=new Chess(fen);
  try{b.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});}catch{return null;}
  if(b.isCheckmate())return {pv:[u],mate:1,cp:100000,depth:99,terminal:true};
  if(b.isDraw())return {pv:[u],mate:null,cp:0,depth:99,terminal:true,draw:true};
  return null;
}
export function promotionLabel(line){
  if(!line)return '…';
  if(line.draw)return 'Ничья';
  if(line.mate!==null&&line.mate!==undefined)return line.mate>0?'Мат '+line.mate:'−Мат '+Math.abs(line.mate);
  return (line.cp>=0?'+':'')+(line.cp/100).toFixed(2);
}
export function promotionBest(lines){return [...lines].sort((a,b)=>score(b)-score(a))[0]||null;}
// Deliberately examine legal tactical roots even if Maia gives them almost zero probability.
function tacticalRoots(fen,legal,probabilities){
 return legal.map(m=>{const u=moveId(m),f=facts(fen,u),p=probabilities.get(u)||0;
   return {u,f,rank:(f.offered.length?8+Math.min(2,f.offered.length):0)+(f.fork?5:0)+(f.force?3:0)+(m.promotion?4:0)+Math.min(1,-Math.log(Math.max(.001,p))*.12)-(f.retreat&&!f.offered.length?2:0)};
 }).filter(x=>x.f.offered.length||x.f.fork||x.f.force).sort((a,b)=>b.rank-a.rank);
}
export function candidateRoots(fen,probabilities,baseline,intensity=70){
 const b=new Chess(fen),legal=b.moves({verbose:true}),allowed=new Set(legal.map(moveId));
 const ranked=[...probabilities].filter(([u,p])=>allowed.has(u)&&Number.isFinite(p)).sort((a,b)=>b[1]-a[1]);
 const top=ranked[0]?.[1]||0, floor=Math.max(.003,top*.045),level=Math.max(0,Math.min(100,intensity));
 const roots=[...baseline.slice(0,2).map(x=>x.pv[0]),...ranked.filter(([,p],i)=>i<2||p>=floor).slice(0,level>=50?3:4).map(([u])=>u)];
 if(level>=35){
  const tactical=tacticalRoots(fen,legal,probabilities);
  roots.push(...tactical.filter(x=>level>=65||x.f.offered.length||x.f.fork).slice(0,level>=90?7:level>=65?4:2).map(x=>x.u));
 }
 for(const m of legal){if(m.promotion||m.san.endsWith('#'))roots.push(moveId(m));}
 return [...new Set(roots)].filter(u=>allowed.has(u));
}
// Similar-depth comparison with a strict advantage guard. It is a finite-search
// estimate, never a guarantee. A move with a known faster mate has priority.
export function safeCompared(reference,candidate,level=100,elo=1800){
 if(!reference||!candidate)return false;
 if(reference.mate>0)return candidate.mate>0&&candidate.mate<=reference.mate;
 if(candidate.mate>0)return true;
 if(candidate.mate<0)return reference.mate<0&&Math.abs(candidate.mate)>=Math.abs(reference.mate);
 if(reference.mate<0)return true;
 const limit=level>=90?95:level>=65?72:50;
 return reference.cp-candidate.cp<=limit&&expected(reference,elo)-expected(candidate,elo)<=(level>=90?.07:.05)&&
   (reference.cp<150||candidate.cp>=Math.max(100,reference.cp-limit))&&
   (reference.cp<-40||candidate.cp>=-65);
}
const distinct=lines=>{const map=new Map();for(const x of lines){const u=x?.pv?.[0];if(u&&(!map.has(u)||x.depth>=map.get(u).depth))map.set(u,x);}return [...map.values()];};
const order=lines=>[...lines].sort((a,b)=>score(b)-score(a));
function boundedPrediction(promise,ms){
 let timer;return Promise.race([promise,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),ms);})]).finally(()=>clearTimeout(timer));
}
// Warm-engine, time-budgeted second pass. Search and Maia are injected so
// cancellation and tests use the same orchestration.
export async function huntTrickster({fen,policy,baseline,screened,intensity,elo=1800,budgetMs=3500,depth=22,search,predict,valid=()=>true,onProgress=()=>{}}){
 const result=new Map();if(intensity<50||!baseline.length||!valid())return result;
 const start=performance.now(),remaining=()=>Math.max(0,budgetMs-(performance.now()-start));
 const usable=()=>valid()&&remaining()>=300;
 const reference=baseline[0],pool=distinct([...baseline,...screened]);
 const tactical=pool.map(line=>{const u=line.pv[0],f=facts(fen,u);return {line,u,f,weight:(f.offered.length?9:0)+(f.fork?5:0)+(f.force?3:0)+Math.min(2,-Math.log(Math.max(.001,policy.get(u)||0))*.22)-Math.max(0,Math.min(250,score(reference)-score(line)))/90};})
 .filter(x=>(x.f.offered.length||x.f.fork||x.f.force)&&!x.f.mateThreat&&(reference.mate>0?x.line.mate>0&&x.line.mate<=reference.mate:x.line.mate>=0||x.line.mate==null)&&score(reference)-score(x.line)<220)
 .sort((a,b)=>b.weight-a.weight).slice(0,intensity>=90?3:intensity>=70?2:1);
 for(const candidate of tactical){
  if(!usable())break;
  const u=candidate.u,roots=[...new Set([reference.pv[0],u,...baseline.slice(0,2).map(l=>l.pv[0])])];
  if(roots.length<2)continue;
  onProgress('Проверка идеи '+u);
  const ms=Math.min(remaining(),intensity>=90?1550:1100);
  const lines=order(await search(fen,roots.length,Math.floor(ms),depth,roots.join(' ')));
  if(!valid())break;
  const played=lines.find(l=>l.pv[0]===u),ref=lines.find(l=>l.pv[0]===reference.pv[0]);
  if(!played||!ref||Math.min(played.depth,ref.depth,lines[0].depth)<12||Math.abs(lines[0].depth-played.depth)>1||!safeCompared(lines[0],played,intensity,elo))continue;
  // Keep the initial advantage as well; avoid optimistic swings in the restricted search.
  if(!safeCompared(reference,played,intensity,elo))continue;
  const options={elo,verified:false,accepted:false,policy:policy.get(u)};
  const verifiedDepth=Math.min(played.depth,lines[0].depth)>=18;
  const b=new Chess(fen);b.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});
  if(verifiedDepth&&candidate.f.offered.length&&usable()&&!b.isGameOver()){
   onProgress('Проверка принятия жертвы');
   const [accept]=await search(b.fen(),1,Math.floor(Math.min(remaining(),1100)),depth,candidate.f.offered.join(' '));
   if(!valid())break;
   options.accepted=!!accept&&accept.depth>=14&&1-expected(accept,elo)>=.48;
   options.acceptedRoot=accept?.pv?.[0];
  }
  // A difficult defense must be both objectively better than alternatives and
  // uncommon in the opponent's Maia policy. Never invent a probability.
  if(verifiedDepth&&usable()&&!b.isGameOver()&&!candidate.f.retreat&&!candidate.f.capture&&options.policy!=null&&options.policy<=.15&&predict){
   const defense=order(await search(b.fen(),Math.min(2,b.moves().length),Math.floor(Math.min(remaining(),950)),depth,''));
   if(!valid())break;
   if(defense.length>1&&defense[0].depth===defense[1].depth&&defense[0].depth>=14){
    options.defenseGap=expected(defense[0],elo)-expected(defense[1],elo);
    options.defenseMove=defense[0].pv[0];
    if(options.defenseGap>=.12&&usable()){
     onProgress('Maia оценивает сложность ответа');
     const human=await boundedPrediction(Promise.resolve().then(()=>predict(b.fen(),[fen])).catch(()=>null),Math.min(remaining(),1000));
     if(!valid())break;
     options.replyPolicy=human?.moves?.get(options.defenseMove);
    }
   }
  }
  options.verified=verifiedDepth;
  const g=grade(fen,lines,played,options);
  result.set(u,{line:played,lines,options,category:g?.category,reason:g?.reason,safe:true,verified:g?.special&&g?.verified});
  if(g?.category==='Brilliant'&&g.verified)break;
 }
 return result;
}
function motifs(fen,u){
  const b=new Chess(fen),m=b.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});
  const desc=describeMove(b,m), flags=[];
  let bonus=0;
  if(b.isCheck()){bonus+=1.15;flags.push('Шах');}
  if(desc.includes('Двойная атака')){bonus+=2.8;flags.push('Двойная атака');}
  if(desc.includes('Связка')){bonus+=2.2;flags.push('Связка');}
  if(m.captured){bonus+=.45;flags.push('Взятие');}
  if(m.promotion&&m.promotion!=='q'){bonus+=3;flags.push('Необычное превращение');}
  const enemy=m.color==='w'?'b':'w';
  if(['q','r','b','n'].includes(m.piece)&&b.attackers(m.to,enemy).length&&!m.captured){bonus+=.9;flags.push('Тактическая провокация');}
  return {bonus,reason:flags.join(' · ')||'Неочевидное продолжение'};
}
export function chooseTrickster(fen,probabilities,baseline,checked,intensity=70,hunted=new Map()){
  const b=new Chess(fen),legal=b.moves({verbose:true}),allowed=new Set(legal.map(moveId)),p=new Map(probabilities);
  const ranked=[...p].filter(([u,v])=>allowed.has(u)&&Number.isFinite(v)).sort((a,b)=>b[1]-a[1]);
  const level=Math.max(0,Math.min(100,Number(intensity)||0))/100;
  if(level===0&&ranked.length)return {u:ranked[0][0],reason:'Обычный выбор Maia',prob:ranked[0][1]};
  const map=new Map();
  for(const line of [...baseline,...checked]){const u=line.pv?.[0];if(!allowed.has(u))continue;
    if(!map.has(u)||line.depth>=map.get(u).depth)map.set(u,line);}
  for(const [u,h] of hunted)if(allowed.has(u)&&h.safe&&h.line)map.set(u,h.line);
  for(const m of legal){if(m.san.endsWith('#')||m.promotion){const u=moveId(m),terminal=terminalLine(fen,u);if(terminal)map.set(u,terminal);}}
  const reference=baseline[0];
  const lines=[...map.values()].filter(x=>{
    const u=x.pv[0],original=baseline.some(l=>l.pv[0]===u);
    if(original||x.terminal||hunted.get(u)?.safe)return true;
    if(reference&&level>=.5&&(x.depth<Math.max(10,reference.depth-4)||!safeCompared(reference,x,level*100)))return false;
    return ranked.some(([v,p])=>v===u&&p>=Math.max(.003,(ranked[0]?.[1]||0)*.045));
  }).sort((a,b)=>score(b)-score(a));
  if(!lines.length)return ranked.length?{u:ranked[0][0],reason:'Проверка недоступна',prob:ranked[0][1]}:null;
  const best=lines[0],bestU=best.pv[0];
  if(best.mate>0){
    // Prefer any equally fast mate; a knight/rook/bishop mate is unusual but
    // never intentionally delay a known faster mate.
    let mates=lines.filter(x=>x.mate===best.mate);
    const unusual=mates.filter(x=>x.pv[0].length===5&&x.pv[0][4]!=='q');if(level>=.65&&unusual.length)mates=unusual;
    mates.sort((a,b)=>{
      const bonus=x=>x.pv[0].length===5&&x.pv[0][4]!=='q'?3*level:0;
      return bonus(b)-bonus(a)+.35*Math.log((p.get(b.pv[0])||.001)/(p.get(a.pv[0])||.001));
    });
    const line=mates[0],u=line.pv[0];
    return {u,line,reason:(hunted.get(u)?.verified?hunted.get(u).category+' · ':'')+(u.length===5&&u[4]!=='q'?'Необычное превращение · мат '+line.mate:'Кратчайший найденный мат '+line.mate),prob:p.get(u)||0,hunt:hunted.get(u)};
  }
  const topP=ranked[0]?.[1]||0;
  // Guard the known advantage while allowing human-plausible tactical options.
  const margin=best.cp>=150?Math.min(85,40+45*level):65+55*level;
  const viable=lines.filter(x=>{
    const u=x.pv[0],prob=p.get(u)||0;
    if(u===bestU)return true;
    if(reference&&level>=.5&&!safeCompared(reference,x,level*100))return false;
    if(x.mate<0&&!(best.mate<0))return false;
    if(best.mate<0)return x.mate<0&&Math.abs(x.mate)>=Math.abs(best.mate)-1;
    if(x.mate!==null)return false;
    if(best.cp>=150&&x.cp<Math.max(70,best.cp-margin))return false;
    if(best.cp>=-40&&x.cp<-90)return false;
    return (best.cp-x.cp<=margin&&prob>=Math.max(.003, topP*.045))||(level>=.5&&hunted.get(u)?.safe&&safeCompared(best,x,level*100)&&safeCompared(baseline[0],x,level*100));
  });
  const evaluated=viable.map(line=>{
    const u=line.pv[0],prob=p.get(u)||.001, motif=motifs(fen,u);
    const loss=Math.max(0,Math.min(300,score(best)-score(line)));
    const hunt=hunted.get(u),bonus=hunt?.verified?({Brilliant:12,Tricky:9,Great:6}[hunt.category]||0):hunt?.safe?1.6:0;
    return {u,line,prob:p.get(u)||0,hunt,reason:hunt?.verified?hunt.category+' · '+hunt.reason:hunt?.safe?'Проверенная идея · '+motif.reason:motif.reason,value:Math.log(prob)*(hunt?.safe?1-.72*level:1)+level*(1.6*motif.bonus+bonus)-loss/(70+65*level)};
  }).sort((a,b)=>b.value-a.value);
  return evaluated[0]||{u:bestU,line:best,reason:'Сохранение позиции',prob:p.get(bestU)||0};
}
