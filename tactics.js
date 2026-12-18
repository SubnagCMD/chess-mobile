// Legal PV steps with descriptive motifs (not a proof of a winning tactic).
import { Chess } from './vendor/chess-1.4.0.js';
const names={p:'пешку',n:'коня',b:'слона',r:'ладью',q:'ферзя',k:'короля'};
const files='abcdefgh';
const cache=new Map();
function pins(board,move){
  const p=board.get(move.to);if(!p||!['b','r','q'].includes(p.type))return false;
  const x=files.indexOf(move.to[0]),y=Number(move.to[1])-1;
  const dirs=p.type==='b'?[[1,1],[1,-1],[-1,1],[-1,-1]]:p.type==='r'?[[1,0],[-1,0],[0,1],[0,-1]]:[[1,1],[1,-1],[-1,1],[-1,-1],[1,0],[-1,0],[0,1],[0,-1]];
  for(const [dx,dy] of dirs){
    let seen=false;
    for(let a=x+dx,b=y+dy;a>=0&&a<8&&b>=0&&b<8;a+=dx,b+=dy){
      const q=board.get(files[a]+(b+1));if(!q)continue;
      if(q.color===p.color)break;
      if(!seen){if(q.type==='k')break;seen=true;}
      else{if(q.type==='k')return true;break;}
    }
  }return false;
}
export function describeMove(board, move){
  const parts=[];
  if(board.isCheckmate())parts.push('Мат');
  else if(board.isCheck())parts.push('Шах');
  if(move.captured)parts.push('Взятие: '+names[move.captured]);
  if(move.promotion)parts.push('Превращение пешки');
  if(move.flags.includes('k')||move.flags.includes('q'))parts.push('Рокировка: безопасность короля');
  if(pins(board,move))parts.push('Связка с королём');
  const targets=board.board().flat().filter(p=>p&&p.color!==move.color&&p.type!=='p'&&board.attackers(p.square,move.color).includes(move.to));
  if(targets.length>=2)parts.push('Двойная атака: '+targets.slice(0,3).map(p=>names[p.type]+' '+p.square).join(', '));
  else if(targets.length===1&&targets[0].type!=='k')parts.push('Атакует '+names[targets[0].type]+' '+targets[0].square);
  if(['d4','e4','d5','e5'].includes(move.to))parts.push('Занятие центра');
  if(['b1','g1','c1','f1','b8','g8','c8','f8'].includes(move.from)&&['n','b'].includes(move.piece))parts.push('Развитие фигуры');
  if(move.piece==='p'&&!move.captured&&!move.promotion)parts.push('Продвижение пешки');
  if(!parts.length)parts.push('Перестановка фигуры');
  return parts.join(' · ');
}
export function buildSteps(fen,pv,limit=5){
  const line=(pv||[]).slice(0,limit),key=fen+'|'+line.join(' ');
  if(cache.has(key))return cache.get(key);
  const board=new Chess(fen),steps=[];
  for(const u of line){
    if(!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u))break;
    try{
      const before=board.fen(),m=board.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});
      steps.push({u,ply:steps.length+1,color:m.color,san:m.san,before,after:board.fen(),description:describeMove(board,m)});
    }catch{break;}
  }
  cache.set(key,steps);if(cache.size>160)cache.delete(cache.keys().next().value);
  return steps;
}
