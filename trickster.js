// Chess-only personality selector. Maia policy supplies human likelihood; Stockfish
// constrains tactical choices. No engine score at finite depth is an absolute guarantee.
import {Chess} from './vendor/chess-1.4.0.js';
import {describeMove} from './tactics.js?v=3.0.0';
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
export function candidateRoots(fen,probabilities,baseline,intensity=70){
  const b=new Chess(fen),legal=b.moves({verbose:true}),allowed=new Set(legal.map(moveId));
  const ranked=[...probabilities].filter(([u,p])=>allowed.has(u)&&Number.isFinite(p)).sort((a,b)=>b[1]-a[1]);
  const top=ranked[0]?.[1]||0, floor=Math.max(.003,top*.045);
  const roots=ranked.filter(([,p],i)=>i<2||p>=floor).slice(0,intensity>=65?6:4).map(([u])=>u);
  for(const m of legal){const u=moveId(m);if(m.promotion||m.san.endsWith('#'))roots.push(u);}
  if(baseline[0]?.pv[0])roots.push(baseline[0].pv[0]);
  return [...new Set(roots)].filter(u=>allowed.has(u));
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
export function chooseTrickster(fen,probabilities,baseline,checked,intensity=70){
  const b=new Chess(fen),legal=b.moves({verbose:true}),allowed=new Set(legal.map(moveId)),p=new Map(probabilities);
  const ranked=[...p].filter(([u,v])=>allowed.has(u)&&Number.isFinite(v)).sort((a,b)=>b[1]-a[1]);
  const level=Math.max(0,Math.min(100,Number(intensity)||0))/100;
  if(level===0&&ranked.length)return {u:ranked[0][0],reason:'Обычный выбор Maia',prob:ranked[0][1]};
  const map=new Map();
  for(const line of [...baseline,...checked]){const u=line.pv?.[0];if(!allowed.has(u))continue;
    if(!map.has(u)||line.depth>=map.get(u).depth)map.set(u,line);}
  for(const m of legal){if(m.san.endsWith('#')||m.promotion){const u=moveId(m),terminal=terminalLine(fen,u);if(terminal)map.set(u,terminal);}}
  const lines=[...map.values()].sort((a,b)=>score(b)-score(a));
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
    return {u,line,reason:u.length===5&&u[4]!=='q'?'Необычное превращение · мат '+line.mate:'Кратчайший найденный мат '+line.mate,prob:p.get(u)||0};
  }
  const topP=ranked[0]?.[1]||0;
  // Guard the known advantage while allowing human-plausible tactical options.
  const margin=best.cp>=150?Math.min(85,40+45*level):65+55*level;
  const viable=lines.filter(x=>{
    const u=x.pv[0],prob=p.get(u)||0;
    if(u===bestU)return true;
    if(x.mate<0&&!(best.mate<0))return false;
    if(best.mate<0)return x.mate<0&&Math.abs(x.mate)>=Math.abs(best.mate)-1;
    if(x.mate!==null)return false;
    if(best.cp>=150&&x.cp<Math.max(70,best.cp-margin))return false;
    if(best.cp>=-40&&x.cp<-90)return false;
    return best.cp-x.cp<=margin&&prob>=Math.max(.003, topP*.045);
  });
  const evaluated=viable.map(line=>{
    const u=line.pv[0],prob=p.get(u)||.001, motif=motifs(fen,u);
    const loss=Math.max(0,Math.min(300,score(best)-score(line)));
    return {u,line,prob:p.get(u)||0,reason:motif.reason,value:Math.log(prob)+level*1.6*motif.bonus-loss/(70+65*level)};
  }).sort((a,b)=>b.value-a.value);
  return evaluated[0]||{u:bestU,line:best,reason:'Сохранение позиции',prob:p.get(bestU)||0};
}
