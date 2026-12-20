import { Maia3 } from './maia/lib/index.web.js';
import { Chess } from './vendor/chess-1.4.0.js';
import { Engine } from './engine.js?v=3.3.0';
import { buildSteps } from './tactics.js?v=3.0.0';
import {candidateRoots,chooseTrickster,huntTrickster,promotionBest,promotionLabel,terminalLine} from './trickster.js?v=3.7.0';
import {categories,colors as iconColors,symbols,reasons,expected,grade,acceptanceRoots,bookEntry,facts} from './grades.js?v=3.3.0';
import { sound, unlockSound, configureSound } from './sound.js?v=3.4.0';
import {pieceSource} from './piece-art.js?v=3.5.0';
import {gameResult,outcomeFor,resultLabel} from './board-result.js?v=3.4.0';
const $ = (id) => document.getElementById(id),
  files = 'abcdefgh',
  names = {
    p: 'Пешка',
    n: 'Конь',
    b: 'Слон',
    r: 'Ладья',
    q: 'Ферзь',
    k: 'Король',
  },
  values = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
let game = new Chess(),
  flipped = false,
  selected = null,
  arrows = [],
  last = null,
  editing = false,
  draft = {},
  turn = 'w',
  generation = 0,
  reviewGen = 0,
  records = [], trail = [];
try {
  let s = JSON.parse(localStorage.getItem('chess-mobile'));
  if (s) {
    game.load(s.fen);
    if(Array.isArray(s.moves)&&s.start){const restored=new Chess(s.start), rows=[];for(const u of s.moves)rows.push(restored.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}));if(restored.fen()===s.fen){game=restored;trail=rows;}}
    else if (s.pgn) { const restored = new Chess(); restored.loadPgn(s.pgn); if (restored.fen() === s.fen) {game = restored;trail=game.history({verbose:true});} }
    last = trail.at(-1) || null;
    records = Array.isArray(s.records) ? s.records : [];
  }
} catch {}
let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer=setTimeout(saveNow, 350);
}
function saveNow() {
  try {
    localStorage.setItem(
      'chess-mobile',
      JSON.stringify({ fen: game.fen(), start:trail[0]?.before||game.fen(), moves:trail.map(m=>m.from+m.to+(m.promotion||'')), records }),
    );
  } catch {
    // A storage restriction must not prevent a move.
  }
}
window.addEventListener('pagehide', saveNow);
for (let i = 600; i <= 2600; i += 100) $('elo').add(new Option(i, i));
$('elo').value = 2200;
for (let i = 1; i <= 3; i++)
  for (let id of ['wa', 'ba']) $(id).add(new Option(i, i));
$('wa').value = $('ba').value = 3;
$('palette').add(new Option('Ластик', 'erase'));
for (const color of ['w', 'b']) {
  for (const [type, name] of Object.entries(names)) {
    $('palette').add(
      new Option(
        name + (color === 'w' ? ' · белые' : ' · чёрные'),
        color === 'w' ? type.toUpperCase() : type,
      ),
    );
  }
}
function square(i) {
  let x = i % 8,
    y = i >> 3;
  return files[flipped ? 7 - x : x] + (flipped ? y + 1 : 8 - y);
}
function xy(s) {
  let x = files.indexOf(s[0]),
    y = 8 - Number(s[1]);
  return flipped ? [7 - x, 7 - y] : [x, y];
}
function material(b, c = 'w') {
  return b
    .board()
    .flat()
    .reduce(
      (a, p) => a + (p ? values[p.type] * (p.color === c ? 1 : -1) : 0),
      0,
    );
}
const board = $('board');
const cells = Array.from({ length: 64 }, (_, index) => {
  const cell = document.createElement('button');
  cell.type = 'button';
  cell.className = 'sq';
  cell.classList.toggle('dark', ((index % 8) + (index >> 3)) % 2 !== 0);
  cell.innerHTML =
    '<img class="piece" alt="" draggable="false" hidden><span class="dot"></span>' +
    (index % 8 === 0
      ? '<span class="coord rank" aria-hidden="true"></span>'
      : '') +
    (index >= 56 ? '<span class="coord file" aria-hidden="true"></span>' : '');
  const kingBadge=document.createElement('span');kingBadge.className='king-outcome';kingBadge.hidden=true;kingBadge.setAttribute('aria-hidden','true');cell.append(kingBadge);cell.kingBadge=kingBadge;
  cell.onclick = () => tap(square(index));
  board.append(cell);
  return cell;
});
const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
svg.setAttribute('class', 'arrows');
svg.setAttribute('viewBox', '0 0 800 800');
svg.setAttribute('aria-hidden', 'true');
board.append(svg);
let ownPreview=null, ownRequest=0;
let arrowKey;
let activeAnimations = [], resultTimer;
let resultBoard=null,resultFen='',resultCached=null;
function resultOf(b){const fen=b.fen();if(resultBoard!==b||resultFen!==fen){resultBoard=b;resultFen=fen;resultCached=gameResult(b);}return resultCached;}
function motionEnabled(){return $('move-animation').checked&&!matchMedia('(prefers-reduced-motion: reduce)').matches;}
function applyAppearance(){board.dataset.motion=motionEnabled()?'on':'off';const v=Math.max(0,Math.min(100,+$('sound-volume').value||0));$('sound-level').textContent=v+'%';configureSound($('sound-enabled').checked,v/100);if(!motionEnabled()){activeAnimations.forEach(a=>a.cancel());activeAnimations=[];board.classList.remove('result-animate');}}
const outcomeIcons={win:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 7l5 5 4-8 4 8 5-5-2 12H5L3 7zM8 16h8"/></svg>',loss:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="m6.5 6.5 11 11m0-11-11 11"/></svg>',draw:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M5 9h14M5 15h14"/></svg>'};
let candidates=[], selectedRoot='', chosenByUser=false, tacticGrades=new Map(), tacticFen='', arrowSide='both';
let latestStats={}, latestTop=null;
let replies=[], replyRoot='', chosenReply='', replyManual=false;
function clearReplies(){replies=[];replyRoot='';chosenReply='';replyManual=false;}
const settingsKey='chm-settings-v3';
const extraPrefs=['style','elo','depth','wa','ba','play-mode','quality-preset','auto','sound-volume','sound-enabled','move-animation'];
const settingsIds=['background-review','deep-grades','quiet-mode','adaptive-mode','live-updates','tactical-view','show-eval','classify-live','show-nps','use-cache','parallel-checks','hash-size','time-limit','pv-length','maia-threads','keep-screen','trickster-intensity','promotion-advice'];
try {const prefs=JSON.parse(localStorage.getItem(settingsKey)||'{}');for(const id of [...settingsIds,...extraPrefs]){const el=$(id);if(prefs[id]!==undefined){if(el.type==='checkbox')el.checked=!!prefs[id];else {const v=String(prefs[id]),old=el.value;el.value=v;if(!el.value)el.value=old;}}}flipped=!!prefs.flipped;arrowSide=['both','own','opponent'].includes(prefs.arrowSide)?prefs.arrowSide:'both';} catch{}
if($('style').value==='Engine'&&$('play-mode').value==='opponent')$('play-mode').value='free';
function savePreferences(){try{localStorage.setItem(settingsKey,JSON.stringify({...Object.fromEntries([...settingsIds,...extraPrefs].map(id=>[id,$(id).type==='checkbox'?$(id).checked:$(id).value])),flipped,arrowSide}));}catch{}}
function personality(){return Math.max(0,Math.min(100,Number($('trickster-intensity').value)||0));}
function renderPersonality(){const v=personality();$('trickster-level').textContent=v+'%';$('trickster-description').textContent=v===0?'Обычный выбор Maia':v<35?'Редкие тактические провокации':v<50?'Поиск тактических угроз':v<75?'Активный поиск жертв и скрытых ответов':v<90?'Приоритет Brilliant и Tricky':'Максимальный поиск Brilliant и Tricky, включая редкие ходы';$('personality-panel').hidden=$('style').value!=='Human';}
function liveEnabled(){return $('live-updates').checked;}
function gradesEnabled(){return $('classify-live').checked;}
function hashSize(){return Math.max(8,Math.min(128,+$('hash-size').value||32));}
let autoLight=false,lagScore=0;
function lightMode(){return $('quiet-mode').checked||($('adaptive-mode').checked&&autoLight);}
function budget(){return Math.max(300,Math.min(lightMode()?1000:12000,+$('time-limit').value||4000));}
function gradeColor(grade){return iconColors[categories.indexOf(grade)]||'#868b92';}
function clearTactics(){candidates=[];selectedRoot='';chosenByUser=false;tacticGrades.clear();tacticFen='';latestStats={};latestTop=null;clearReplies();$('branch-source').textContent='';$('engine-stats').textContent='Depth — · NPS —';renderTacticPanel();}
function gradeKey(step){return step.before+'|'+step.u;}
function getSteps(){
  const candidate=candidates.find(x=>x.u===selectedRoot);
  if(!candidate||!tacticFen)return [];
  const reply=replyRoot===selectedRoot&&replies.find(x=>x.pv[0]===chosenReply);
  return buildSteps(tacticFen,reply?[candidate.u,...reply.pv]:candidate.pv,+$('pv-length').value||5);
}
function updateCandidates(fen,list,source){
  tacticFen=fen;
  const seen=new Set();
  candidates=list.filter(x=>x.u&&!seen.has(x.u)&&seen.add(x.u));
  const old=selectedRoot;if(!chosenByUser||!candidates.some(x=>x.u===selectedRoot))selectedRoot=candidates[0]?.u||'';if(old!==selectedRoot)clearReplies();
  $('branch-source').textContent=source;
  renderTacticPanel();
  drawArrows();
}
function renderTacticPanel(){
  const enabled=$('tactical-view').checked&&!editing&&!ownPreview&&!practiceHidden&&!resultOf(game);
  $('tactic-panel').hidden=!enabled;
  if(!enabled)return;
  const select=$('branch-select'), choices=candidates.map((x,i)=>({u:x.u,label:(i+1)+'. '+(buildSteps(tacticFen,[x.u],1)[0]?.san||x.u)+(x.prob!==undefined?' · '+(x.prob*100).toFixed(1)+'%':'')}));
  const key=JSON.stringify(choices);
  if(select.dataset.key!==key){select.replaceChildren();for(const x of choices)select.add(new Option(x.label,x.u));select.dataset.key=key;}
  select.disabled=!choices.length;if(selectedRoot)select.value=selectedRoot;
  const replySelect=$('reply-select'), rootStep=selectedRoot&&tacticFen?buildSteps(tacticFen,[selectedRoot],1)[0]:null;
  const replyChoices=rootStep&&replyRoot===selectedRoot?replies.map(x=>({u:x.pv[0],label:buildSteps(rootStep.after,[x.pv[0]],1)[0]?.san||x.pv[0]})):[];
  const replyKey=JSON.stringify(replyChoices);
  if(replySelect.dataset.key!==replyKey){replySelect.replaceChildren();for(const x of replyChoices)replySelect.add(new Option(x.label,x.u));replySelect.dataset.key=replyKey;}
  $('reply-row').hidden=replyChoices.length===0;replySelect.disabled=!replyChoices.length;if(chosenReply)replySelect.value=chosenReply;
  $('view-both').setAttribute('aria-pressed',String(arrowSide==='both'));$('view-own').setAttribute('aria-pressed',String(arrowSide==='own'));$('view-opponent').setAttribute('aria-pressed',String(arrowSide==='opponent'));
  const steps=getSteps(), list=$('tactic-steps');const threat=steps.find(x=>x.color!==mySide());$('threat-hint').textContent=threat?'Возможный ответ: '+threat.san+' — '+threat.description:'';
  const signature=JSON.stringify([arrowSide,flipped,steps.map(x=>[x.u,x.ply,tacticGrades.get(gradeKey(x))||'',x.description])]);
  if(list.dataset.key!==signature){
    list.dataset.key=signature;list.replaceChildren();
    if(!steps.length){const empty=document.createElement('small');empty.textContent='Продолжение появится по мере расчёта.';list.append(empty);}
    for(const step of steps){
      const row=document.createElement('div');row.className='tactic-step';
      const own=step.color===mySide();row.classList.toggle('step-muted',arrowSide!=='both'&&(own?arrowSide!=='own':arrowSide!=='opponent'));
      const grade=tacticGrades.get(gradeKey(step));const number=document.createElement('span');number.className='step-number';number.textContent=step.ply;number.style.background=gradeColor(grade);
      const text=document.createElement('div');const name=document.createElement('strong');name.textContent=step.san+' · '+(own?'Вы':'Ответ');const desc=document.createElement('small');desc.textContent=step.description+(grade?' · '+grade+' · '+(reasons[grade]||'')+(grade==='Book'&&bookEntry(step.before,step.u)?.[1]?' · '+bookEntry(step.before,step.u)[1]:'')+(['Brilliant','Great','Tricky','Forced','Book'].includes(grade)?'':' · предварительно'):' · без оценки');text.append(name,desc);row.append(number,text);list.append(row);
    }
  }
  $('engine-stats').hidden=!$('show-nps').checked;
  $('engine-stats').textContent=latestStats.depth?'Depth '+latestStats.depth+' · '+(latestStats.nps?Math.round(latestStats.nps).toLocaleString('ru-RU')+' NPS':'NPS —'):'Depth — · NPS —';
}
function applyVisibility(){
  $('eval').hidden=practiceHidden||!$('show-eval').checked;
  $('material').hidden=!$('show-eval').checked;
  $('engine-stats').hidden=!$('show-nps').checked;
  if(latestTop)publishStats(latestStats,latestTop);
  else if(!$('show-eval').checked) $('status').textContent=activeAnalysis?'Анализ…':'Готово';
  render();
}


function render(move) {
  if (move || editing) {
    activeAnimations.forEach((animation) => animation.cancel());
    activeAnimations = [];
    for(const cell of cells)cell.classList.remove('promotion-flash');
  }
  const shown = ownPreview ? ownPreview.board : game;
  const side = shown.turn();
  const check = !editing && shown.isCheck();
  const result = !editing&&!ownPreview?resultOf(shown):null;
  const legal = new Set(
    !editing && !ownPreview && !result && selected
      ? game.moves({ square: selected, verbose: true }).map((move) => move.to)
      : [],
  );
  cells.forEach((cell, index) => {
    const s = square(index);
    const piece = editing ? draft[s] : shown.get(s);
    const image = cell.firstElementChild;
    cell.dataset.square = s;
    cell.classList.toggle(
      'last',
      !editing && !ownPreview && (s === last?.from || s === last?.to),
    );
    cell.classList.toggle('selected', !editing && s === selected);
    cell.classList.toggle(
      'check',
      check && piece?.type === 'k' && piece.color === side,
    );
    const outcome=piece?.type==='k'?outcomeFor(result,piece.color):'';
    cell.classList.toggle('winner',outcome==='win');cell.classList.toggle('loser',outcome==='loss');cell.classList.toggle('draw-king',outcome==='draw');cell.classList.toggle('result-king',!!outcome);
    const marker=cell.kingBadge;marker.hidden=!outcome;if(marker.dataset.outcome!==outcome){marker.dataset.outcome=outcome;marker.innerHTML=outcomeIcons[outcome]||'';}
    if(outcome)marker.title=outcome==='win'?'Победа':outcome==='loss'?'Поражение':'Ничья';
    cell.classList.toggle('legal', legal.has(s));
    cell.classList.toggle('occupied', Boolean(piece));
    cell.setAttribute(
      'aria-label',
      piece
        ? s +
            ', ' +
            names[piece.type] +
            (piece.color === 'w' ? ', белые' : ', чёрные')+(outcome==='win'?', победа':outcome==='loss'?', поражение':outcome==='draw'?', ничья':'')
        : s,
    );
    cell.setAttribute('aria-pressed', String(!editing && s === selected));
    image.hidden = !piece;
    if (piece) {
      const src = pieceSource(piece.color,piece.type);
      if (image.getAttribute('src') !== src) image.src = src;
    }
    const rank = cell.querySelector('.rank');
    const file = cell.querySelector('.file');
    if (rank) rank.textContent = s[1];
    if (file) file.textContent = s[0];
  });
  if (move && motionEnabled()) {
    if(move.captured)animateCapture(move);
    animatePiece(move.from, move.to);
    if(move.promotion){const [x,y]=xy(move.to);cells[y*8+x].classList.add('promotion-flash');}
    if (move.flags.includes('k'))
      animatePiece('h' + move.to[1], 'f' + move.to[1]);
    if (move.flags.includes('q'))
      animatePiece('a' + move.to[1], 'd' + move.to[1]);
  }
  const resultPanel=$('game-result');resultPanel.hidden=!result;const label=resultLabel(result,$('play-mode').value,mySide());if(resultPanel.textContent!==label)resultPanel.textContent=label;resultPanel.dataset.outcome=outcomeFor(result,mySide());
  if(!result||!motionEnabled()){clearTimeout(resultTimer);board.classList.remove('result-animate');}
  else if(move){clearTimeout(resultTimer);board.classList.add('result-animate');resultTimer=setTimeout(()=>board.classList.remove('result-animate'),900);}
  renderTacticPanel();drawArrows();
  const n = $('show-eval').checked ? material(shown) : 0;
  $('turn-label').textContent = ownPreview ? 'Разбор вашего хода: '+ownPreview.move.san : editing
    ? 'Редактор позиции'
    : result
      ? result.winner?'Мат':'Ничья'
      : side === 'w'
        ? 'Ход белых'
        : 'Ход чёрных';
  $('material').textContent = editing
    ? ''
    : n
      ? (n > 0 ? 'Белые +' : 'Чёрные +') + Math.abs(n)
      : 'Материал равен';
  $('undo').disabled = !last || editing;
  $('reset').disabled = editing;
  $('analyse').disabled = editing||!!result;
  renderStats();
}

function animatePiece(from, to) {
  const [x, y] = xy(from);
  const [a, b] = xy(to);
  const image = cells[b * 8 + a].firstElementChild;
  const cell = image.parentElement;
  if (!image.animate) return;
  cell.classList.add('moving');
  const animation = image.animate(
    [
      {
        transform:
          'translate(' +
          ((x - a) * 100) / 0.95 +
          '%, ' +
          ((y - b) * 100) / 0.95 +
          '%)',
      },
      { transform: 'none' },
    ],
    { duration: Math.min(215,135+Math.hypot(x-a,y-b)*11), easing: 'cubic-bezier(.16,.76,.24,1)' },
  );
  activeAnimations.push(animation);
  function cleanup() {
    cell.classList.remove('moving');
    activeAnimations = activeAnimations.filter((item) => item !== animation);
  }
  animation.onfinish = animation.oncancel = cleanup;
}

function animateCapture(move){
 const square=move.flags.includes('e')?move.to[0]+move.from[1]:move.to,[x,y]=xy(square);
 const ghost=document.createElement('img');if(!ghost.animate)return;
 ghost.className='capture-ghost';ghost.alt='';ghost.src=pieceSource(move.color==='w'?'b':'w',move.captured);
 ghost.style.left=(x*12.5+.3125)+'%';ghost.style.top=(y*12.5+.3125)+'%';board.append(ghost);
 const animation=ghost.animate([{opacity:.9,transform:'scale(1)'},{opacity:0,transform:'scale(.75)'}],{duration:135,easing:'ease-out'});
 activeAnimations.push(animation);animation.onfinish=animation.oncancel=()=>{ghost.remove();activeAnimations=activeAnimations.filter(a=>a!==animation);};
}
let practiceHidden=false;
function drawArrows(){
  let display=[];
  if(!editing&&!practiceHidden){
    if(ownPreview)display=ownPreview.arrows.map(u=>({u,color:ownPreview.colors?.[u]||'#868b92'}));
    else if($('tactical-view').checked){
      display=getSteps().filter(step=>arrowSide==='both'||(arrowSide==='own'?(step.color===mySide()):(step.color!==mySide()))).map(step=>({u:step.u,number:step.ply,color:gradeColor(tacticGrades.get(gradeKey(step))),future:step.ply>1,own:step.color===mySide()}));
    }else if(arrowSide==='both'||(arrowSide==='own'?game.turn()===mySide():game.turn()!==mySide())){
      display=arrows.map(u=>({u,color:arrowColors[u]||'#868b92'}));
    }
  }
  const key=JSON.stringify([flipped,display]);if(arrowKey===key)return;arrowKey=key;
  const previous=new Map(Array.from(svg.children,el=>[el.dataset.key,el]));const next=new Set();const labels=[];
  for(const [i,item] of display.entries()){
    const {u,color,number,future,own}=item;const id=u+'|'+(number||i);
    let [x,y]=xy(u.slice(0,2)),[a,b]=xy(u.slice(2,4));x=x*100+50;y=y*100+50;a=a*100+50;b=b*100+50;
    const angle=Math.atan2(b-y,a-x), dx=Math.cos(angle),dy=Math.sin(angle);
    let cx=(x+a)/2-dy*23,cy=(y+b)/2+dx*23;
    if(labels.some(([lx,ly])=>Math.hypot(cx-lx,cy-ly)<40)){cx+=(dx+dy)*40;cy+=(dy-dx)*40;}
    cx=Math.max(22,Math.min(778,cx));cy=Math.max(22,Math.min(778,cy));labels.push([cx,cy]);
    let el=previous.get(id);if(!el){el=document.createElementNS('http://www.w3.org/2000/svg','g');el.dataset.key=id;svg.append(el);}
    const body=`<path d="M${x} ${y} L${a-25*dx} ${b-25*dy}" stroke="${color}" stroke-width="16" stroke-linecap="round" ${future?'stroke-dasharray="20 8"':''}/><path d="M${a} ${b} L${a-35*Math.cos(angle-.55)} ${b-35*Math.sin(angle-.55)} L${a-35*Math.cos(angle+.55)} ${b-35*Math.sin(angle+.55)} Z" fill="${color}"/>`+
      (number?`<circle cx="${cx}" cy="${cy}" r="20" fill="${color}" stroke="${own?'#f6f6ef':'#202020'}" stroke-width="4"/><text x="${cx}" y="${cy}" dominant-baseline="central" text-anchor="middle" font-size="25" fill="#fff" font-weight="800" stroke="#151515" stroke-width="1" paint-order="stroke">${number}</text>`: '');
    if(el.dataset.markup!==body){el.innerHTML=body;el.dataset.markup=body;}next.add(id);
  }
  for(const [id,el] of previous)if(!next.has(id))el.remove();
}

function badge(category) {
  const i = categories.indexOf(category), el = document.createElement('span');
  el.className = 'move-badge'; el.style.background = iconColors[i] || '#777';
  el.textContent = symbols[i] || '…'; el.title = category+' · '+(reasons[category]||''); return el;
}
const mySide = () => flipped ? "b" : "w";
const sideLabel = c => (c === mySide() ? "Вы" : "Соперник") + (c === "w" ? " (белые)" : " (чёрные)");
// Uncalibrated training estimate, not a measured rating.
function metrics(best, played, lines, legal) {
  const cp = best.mate === null && played.mate === null ? Math.min(600, Math.max(0,best.cp-played.cp)) : best.mate > 0 && !(played.mate > 0) || played.mate < 0 && !(best.mate < 0) ? 600 : 0;
  const loss = Math.max(0,ep(best)-ep(played));
  return {cp,loss,legal,quality: Math.max(0,1-Math.max(loss*2.5,Math.sqrt(cp/600)))};
}
function estimateElo(rows) {
  const a=rows.filter(r=>r.legal>1 && Number.isFinite(r.quality));
  if(a.length<5) return null;
  const mean=k=>a.reduce((n,r)=>n+r[k],0)/a.length;
  const severe=a.filter(r=>r.cp>=200 || r.loss>=.2).length/a.length;
  return Math.round(Math.max(100,Math.min(2800,2800-2200*(1-mean('quality'))-1200*severe-5*mean('cp')))/50)*50;
}
let statsRecords=null, statsLength=-1, statsSide=null, statsEditing=null, statsLast=null, statsMode=null;
function renderStats() {
  const mode=$('play-mode').value;if(statsRecords===records&&statsLength===trail.length&&statsSide===flipped&&statsEditing===editing&&statsLast===last&&statsMode===mode)return;
  statsRecords=records;statsLength=trail.length;statsSide=flipped;statsEditing=editing;statsLast=last;statsMode=mode;
  const mine=records.filter(r=>r.color===mySide() && r.legal>1 && Number.isFinite(r.quality));
  const total=trail.filter(m=>m.color===mySide()).length;const forced=records.filter(r=>r.color===mySide()&&r.legal===1).length;
  const accuracy=mine.length ? (100*mine.reduce((sum,r)=>sum+r.quality,0)/mine.length).toFixed(1)+"%" : "—";
  const elo=estimateElo(mine), acpl=mine.length?Math.round(mine.reduce((n,r)=>n+r.cp,0)/mine.length):'—';
  $("live-accuracy").textContent="Точность: "+accuracy+" · ACPL*: "+acpl+" · проверено "+(mine.length+forced)+" / "+total;
  $("live-elo").textContent=elo===null?'Недостаточно данных':"≈ "+elo+(mine.length<20||mine.length<total?' · предварительно':'');
  $("my-side").textContent = $("play-mode").value === "free" ? "Свободная доска · ваши "+(flipped?"чёрные":"белые")+" (снизу)" : "Вы играете за " + (flipped ? "чёрных" : "белых");
  const counts={w:{},b:{}};for(const r of records)if(counts[r.color])counts[r.color][r.category]=(counts[r.color][r.category]||0)+1;
  const box = $('stats'); box.replaceChildren();
  for (const label of ['Класс',sideLabel(mySide()),sideLabel(flipped?'w':'b')]) { const el=document.createElement('strong'); el.textContent=label; box.append(el); }
  for (const k of categories) {
    const label=document.createElement('span'); label.append(badge(k),document.createTextNode(' '+k)); box.append(label);
    for(const c of [mySide(),flipped?'w':'b']) { const n=document.createElement('span'); n.textContent=counts[c][k]||0; box.append(n); }
  }
  for(const cell of cells) cell.querySelector('.board-badge')?.remove();
  const r=records.find(r=>r.ply===trail.length && r.fen===game.fen());
  if(!editing && last && r) { const cell=cells.find(c=>c.dataset.square===last.to); const el=badge(r.category); el.classList.add('board-badge'); cell?.append(el); }
}
function tap(s) {
  if(ownPreview)return;
  if(!editing&&resultOf(game))return;
  if (!editing && $('play-mode').value === 'opponent' && $('style').value === 'Human' && game.turn() !== mySide()) return;
  if (editing) {
    let p = $('palette').value;
    if (p === 'erase') delete draft[s];
    else
      draft[s] = {
        type: p.toLowerCase(),
        color: p === p.toUpperCase() ? 'w' : 'b',
      };
    syncFen();
    render();
    return;
  }
  let m =
    selected &&
    game.moves({ square: selected, verbose: true }).filter((m) => m.to === s);
  if (m?.length) {
    unlockSound();
    if (m.length > 1) {
      promote(m);
      return;
    }
    play(m[0]);
    return;
  }
  selected = game.get(s)?.color === game.turn() ? s : null;
  render();
}

let promotionRequest=0, promotionActive=false;
function cancelPromotion(){promotionRequest++;if(promotionActive){promotionActive=false;previewEngine.cancel();}}
function promote(moves){
  const dialog=$('promotion'),choices=$('promotion-choices'),fen=game.fen(),request=++promotionRequest;
  const advisory=$('promotion-advice').checked, buttons=new Map(), results=new Map();
  choices.replaceChildren();$('promotion-status').textContent=advisory?'Проверка вариантов…':'';
  for(const move of [...moves].sort((a,b)=>'qrbn'.indexOf(a.promotion)-'qrbn'.indexOf(b.promotion))){
    const u=uci(move),button=document.createElement('button'),img=document.createElement('img'),label=document.createElement('small'),value=document.createElement('small');
    img.src=pieceSource(move.color,move.promotion);img.alt=names[move.promotion];button.type='button';label.textContent=names[move.promotion];value.textContent=advisory?'…':'';
    button.append(img,label,value);buttons.set(u,{button,value});
    button.onclick=()=>{if(game.fen()!==fen)return;cancelPromotion();dialog.close();unlockSound();play(move);};
    choices.append(button);
    if(advisory){const t=terminalLine(fen,u);if(t)results.set(u,t);}
  }
  dialog.onclose=cancelPromotion;dialog.showModal();
  if(!advisory)return;
  const valid=()=>request===promotionRequest&&game.fen()===fen&&dialog.open&&!editing;
  const update=(lines,final=false)=>{
    if(!valid())return;
    for(const line of lines){const u=line.pv[0];if(buttons.has(u)&&!results.get(u)?.terminal)results.set(u,line);}
    const best=promotionBest([...results.values()]);
    for(const [u,row] of buttons){const line=results.get(u);row.value.textContent=promotionLabel(line);row.button.classList.toggle('promotion-best',best?.pv[0]===u);row.button.setAttribute('aria-label',row.button.firstElementChild.alt+(line?' · '+promotionLabel(line):'')+(best?.pv[0]===u?' · рекомендуемый вариант':''));}
    $('promotion-status').textContent=final?(results.size===buttons.size?'Проверены все превращения':'Не все варианты успели рассчитаться'):'Предварительная оценка · '+results.size+'/'+buttons.size;
  };
  update([]);
  if(results.size===buttons.size){update([],true);return;}
  promotionActive=true;
  const roots=[...buttons.keys()].filter(u=>!results.has(u));
  previewEngine.search(fen,roots.length,Math.min(2500,Math.max(1000,budget())),Math.min(20,numberSetting('depth')),roots.join(' '),25000,{onUpdate:lines=>{if(liveEnabled())update(lines);},hash:hashSize()})
    .then(lines=>update(lines,true)).catch(()=>{if(valid())$('promotion-status').textContent='Оценка недоступна. Выберите фигуру.';}).finally(()=>{if(request===promotionRequest)promotionActive=false;});
}

function play(choice) {
  if(resultOf(game))return;
  last = game.move(choice);trail.push(last);selected=null;
  unlockSound();
  const result=resultOf(game);
  const kind=result?(result.winner===null?'draw':result.winner===mySide()?'victory':'defeat'):
    last.flags.includes('k')||last.flags.includes('q')?'castle':last.promotion?'promotion':
    game.isCheck()?(last.captured?'captureCheck':'check'):last.captured?'capture':'move';
  sound(kind);
  changed(last);scheduleReview();
}
const persistentKey='chess-evaluations-v3.3-sf18';
const moveCache = new Map(), recentGrades=new Map();
try{localStorage.removeItem?.('chess-evaluations-v3-sf18');}catch{}
try {const saved=JSON.parse(localStorage.getItem(persistentKey)||'[]');for(const [k,v] of saved.slice(-600))if(typeof k==='string'&&v&&typeof v.category==='string')moveCache.set(k,v);}catch(e){}
let cacheTimer;
function flushCache(){try{localStorage.setItem(persistentKey,JSON.stringify([...moveCache]));}catch(e){}}
addEventListener('pagehide',flushCache);
let arrowColors={};
const cacheKey = (fen,depth,u) => `${fen}|${depth}|${u}|${$('elo').value}|${$('deep-grades').checked}`;
function remember(k,v){if(!$('use-cache').checked)return;moveCache.delete(k);moveCache.set(k,v);if(moveCache.size>600)moveCache.delete(moveCache.keys().next().value);if(!cacheTimer)cacheTimer=setTimeout(()=>{cacheTimer=null;flushCache();},3000);}
function cached(fen,depth,u){
  if(!$('use-cache').checked)return (fen===game.fen()||fen===trail.at(-1)?.before)?recentGrades.get(fen+'|'+u+'|'+$('elo').value+'|'+$('deep-grades').checked):undefined;
  for(let d=depth;d<=30;d++){const v=moveCache.get(cacheKey(fen,d,u));if(v)return v;}
  // Short searches may end before the target. Actual depth remains explicit.
  for(let d=depth-1;d>=8;d--){const v=moveCache.get(cacheKey(fen,d,u));if(v)return v;}
}
const ep=x=>expected(x,+$('elo').value);
function previousError(fen){const i=trail.at(-1)?.after===fen?trail.length-1:trail.at(-2)?.after===fen?trail.length-2:-1;return i>=0&&records.some(r=>r.ply===i+1&&['Mistake','Blunder','Inaccuracy'].includes(r.category));}
function classifyLine(fen,lines,p){return grade(fen,lines,p,{elo:+$('elo').value,previousError:previousError(fen)})?.category;}
function scored(fen,u,lines,p,depth,extra={}){
 const b=new Chess(fen),best=lines[0],g=grade(fen,lines,p,{elo:+$('elo').value,previousError:previousError(fen),...extra}),actualDepth=Math.min(best.depth,p.depth);
 const v={...g,...metrics(best,p,lines,b.moves().length),rawCp:best.mate===null&&p.mate===null?Math.max(0,best.cp-p.cp):null,top:best.pv[0]===u,eval:p.cp,depth:actualDepth};
 const old=cached(fen,actualDepth,u);if(old?.verified&&!v.verified&&old.depth>=actualDepth)return old;
 recentGrades.set(fen+'|'+u+'|'+$('elo').value+'|'+$('deep-grades').checked,v);if(recentGrades.size>96)recentGrades.delete(recentGrades.keys().next().value);remember(cacheKey(fen,actualDepth,u),v);return v;
}
async function verifyGrade(fen,u,engine,valid,base,played){
 const provisional=grade(fen,base,played,{elo:+$('elo').value,previousError:previousError(fen)});
 if(!$('deep-grades').checked||lightMode()||!provisional?.needsDeep||!valid())return null;
 const depth=Math.min(30,Math.max(22,numberSetting('depth')+4)),ms=Math.min(3000,Math.max(850,budget()));
 const legal=new Chess(fen).moves().length;
 const lines=await engine.search(fen,Math.min(3,legal),ms,depth);
 if(!valid()||!lines.length)return null;
 let p=lines.find(x=>x.pv[0]===u);
 if(!p){p=(await engine.search(fen,1,ms,depth,u))[0];if(!valid()||!p)return null;}
 // No special label from a very shallow or mismatched search.
 if(Math.min(lines[0].depth,p.depth)<18||Math.abs(lines[0].depth-p.depth)>2)return null;
 let accepted=false,acceptedRoot,policy,replyPolicy,defenseGap=0,defenseMove;
 const roots=acceptanceRoots(fen,u),b=new Chess(fen);moveU(b,u);
 if(roots.length&&!b.isGameOver()){
   const def=await engine.search(b.fen(),1,Math.min(ms,1200),depth,roots.join(' '));if(!valid())return null;
   // Opponent's strongest acceptance must still leave the mover at least equal.
   accepted=!!def[0]&&def[0].depth>=14&&1-ep(def[0])>=.48;acceptedRoot=def[0]?.pv?.[0];
 }
 if(['Good','Inaccuracy'].includes(provisional.category)&&!b.isGameOver()){
   try{
     const human=await predictMaia(fen,+$('elo').value,[],valid);if(!valid())return null;policy=human.moves.get(u);
     const defense=await engine.search(b.fen(),Math.min(2,b.moves().length),Math.min(ms,1300),depth);if(!valid())return null;
     if(defense.length>1&&defense[0].depth===defense[1].depth&&defense[0].depth>=14){defenseGap=ep(defense[0])-ep(defense[1]);const reply=await predictMaia(b.fen(),+$('elo').value,[fen],valid);if(!valid())return null;defenseMove=defense[0].pv[0];replyPolicy=reply.moves.get(defenseMove);}
   }catch(e){if(!valid())return null;}
 }
 return scored(fen,u,lines,p,depth,{verified:true,accepted,acceptedRoot,policy,replyPolicy,defenseGap,defenseMove});
}
const previewEngine=new Engine();
const analysis = new Engine(),
  reviewer = new Engine(), tacticEngine = new Engine();
const engines=[analysis,reviewer,previewEngine,tacticEngine];
function configureEngines(){for(const engine of engines)engine.setHash(hashSize());}
const uci = (m) => m.from + m.to + (m.promotion || '');
const moveU = (b, u) =>
  b.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
function changed(move) {
  if(!move)resultBoard=null;
  practiceHidden=false;$('practice').textContent='Скрыть подсказки · тренировка';$('maia-info').hidden=false;$('status').hidden=false;$('eval').hidden=practiceHidden||!$('show-eval').checked;
  cancelPromotion();closeOwnPreview();
  invalidateBranch(); branchBusy=false; reviewer.cancel(); reviewGen++;
  generation++; botChoice=null; maiaChoices=[]; $('maia-play').hidden=true; $('maia-info').textContent='';
  analysis.cancel(); tacticEngine.cancel();
  arrows = []; arrowColors={}; clearTactics();
  $('review').textContent = '';
  $('fill').style.width = '50%';
  $('status').textContent = !!resultOf(game) ? 'Партия завершена' : 'Готово';
  if(move){const legal=new Chess(move.before).moves().length;const v=legal===1&&gradesEnabled()?{category:'Forced',reason:reasons.Forced,verified:true,legal:1,quality:1,cp:0,loss:0,depth:0}:cached(move.before,numberSetting('depth'),uci(move));if(v){const ply=trail.length;records=[...records.filter(r=>r.ply!==ply),{color:move.color,...v,fen:move.after,ply}];$('review').textContent=move.san+' — '+v.category+' · '+(v.reason||reasons[v.category])+(v.verified?' · проверено':' · предварительно');}}
  save();
  activeAnalysis=0;clearProgress();queueAuto();scheduleReview();
  render(move);
}
function numberSetting(id) {
  const input = $(id);
  const value = Number(input.value || input.defaultValue);
  return Math.min(
    Number(input.max),
    Math.max(Number(input.min), Math.trunc(value)),
  );
}

let maiaModel, maiaLoad, maiaChoices=[], maiaFen='', loadedThreads=0, botChoice=null;
function maiaThreads(){
  if(globalThis.crossOriginIsolated!==true)return 1;
  const cap=Math.max(1,Math.min(4,Math.floor((navigator.hardwareConcurrency||2)/2)));
  return Math.max(1,Math.min(cap,+$('maia-threads').value||cap));
}
let maiaQueue=Promise.resolve(), maiaWorker=null, maiaWorkerFailed=false, maiaRequestId=0;
const maiaPending=new Map();
function failMaiaWorker(error){
  maiaWorkerFailed=true;maiaWorker?.terminate();maiaWorker=null;
  for(const request of maiaPending.values()){clearTimeout(request.timer);request.reject(error);}
  maiaPending.clear();
}
function predictInWorker(fen,elo,priorFens,threads){
  return new Promise((resolve,reject)=>{
    try{
      if(!maiaWorker){
        const w=new Worker(new URL('./maia-worker.js?v=3.0.0',import.meta.url),{type:'module'});maiaWorker=w;
        w.onmessage=({data})=>{
          const request=maiaPending.get(data.id);if(!request)return;maiaPending.delete(data.id);clearTimeout(request.timer);
          if(data.error)request.reject(Error(data.error));else request.resolve({moves:new Map(data.moves)});
        };
        w.onerror=()=>failMaiaWorker(Error('Maia worker unavailable'));
      }
      const id=++maiaRequestId,timer=setTimeout(()=>failMaiaWorker(Error('Maia worker timed out')),45000);
      maiaPending.set(id,{resolve,reject,timer});
      maiaWorker.postMessage({id,fen,elo,priorFens,threads});
    }catch(e){failMaiaWorker(e);reject(e);}
  });
}
async function predictLocally(fen,elo,priorFens,threads,valid){
  if(!maiaLoad||loadedThreads!==threads){
    if(maiaModel&&typeof maiaModel.close==='function')await maiaModel.close();
    loadedThreads=threads;
    maiaLoad=(async()=>{const m=new Maia3({variant:'5m',url:new URL('./maia/maia3_5m.onnx',import.meta.url).href,wasmPaths:new URL('./maia/',import.meta.url).href,numThreads:threads,topK:0});await m.load();return m;})().catch(e=>{maiaLoad=null;throw e;});
  }
  maiaModel=await maiaLoad;if(!valid())throw Error('cancelled');return maiaModel.predict({fen,priorFens,selfElo:elo,oppoElo:elo,topK:0});
}

const maiaPredictions=new Map();
function predictMaia(fen,elo,priorFens=trail.slice(-8).map(m=>m.before),valid=()=>true){
  const key=JSON.stringify([fen,elo,priorFens]);
  if($('use-cache').checked&&maiaPredictions.has(key))return Promise.resolve(maiaPredictions.get(key));
  const run=async()=>{
    if(!valid())throw Error('cancelled');
    const threads=maiaThreads();
    let result;
    if(!maiaWorkerFailed){try{result=await predictInWorker(fen,elo,priorFens,threads);}catch(e){failMaiaWorker(e);}}
    if(!result){if(!valid())throw Error('cancelled');result=await predictLocally(fen,elo,priorFens,threads,valid);}
    if($('use-cache').checked){maiaPredictions.set(key,result);if(maiaPredictions.size>64)maiaPredictions.delete(maiaPredictions.keys().next().value);}
    return result;
  };
  const result=maiaQueue.then(run);maiaQueue=result.catch(()=>{});return result;
}

function closeOwnPreview(){
  ownRequest++; previewEngine.cancel(); ownPreview=null; $('own-review-info').textContent=''; $('own-review').textContent='Разобрать последний ход';
}
$('own-review').onclick=async()=>{
  if(ownPreview){closeOwnPreview();render();queueAuto();return;}
  if(editing)return;
  invalidateBranch();branchBusy=false;reviewGen++;reviewer.cancel();analysis.cancel();generation++;activeAnalysis=0;clearTimeout(autoTimer);autoTimerPending=false;clearProgress();
  const i=$('play-mode').value==='free' ? trail.length-1 : trail.findLastIndex(m=>m.color===mySide());
  if(i<0){$('own-review-info').textContent='Сначала сделайте свой ход.';return;}
  const m=trail[i], g=++ownRequest, elo=+$('elo').value;
  $('own-review-info').textContent='Maia анализирует сыгранный ход…';
  try{
    const b=new Chess(m.before), legal=new Set(b.moves({verbose:true}).map(uci));
    const valid=()=>g===ownRequest&&trail[i]===m&&!editing;
    const result=await predictMaia(m.before,elo,trail.slice(Math.max(0,i-8),i).map(x=>x.before),valid);
    if(g!==ownRequest||trail[i]!==m||editing)return;
    const ranked=[...result.moves].filter(([u])=>legal.has(u)).sort((a,b)=>b[1]-a[1]);
    const top=ranked.slice(0,+$(m.color==='w'?'wa':'ba').value), p=ranked.find(([u])=>u===uci(m))?.[1];
    const depth=numberSetting('depth'), colors={};
    let lines;
    for(const [u] of top){
      let v=cached(m.before,depth,u);
      if(!v){
        if(!lines){lines=await previewEngine.search(m.before,Math.min(3,legal.size),1200,depth);if(g!==ownRequest)return;if(!lines.length)throw Error('Нет оценки');for(const line of lines)scored(m.before,line.pv[0],lines,line,depth);}
        v=cached(m.before,depth,u);
        if(!v){const p=(await previewEngine.search(m.before,1,1200,depth,u))[0];if(g!==ownRequest)return;if(p)v=scored(m.before,u,lines,p,depth);}
      }
      colors[u]=iconColors[categories.indexOf(v?.category)]||'#a3a3a3';
    }
    let rec=records.find(r=>r.ply===i+1&&r.fen===m.after);
    if(!rec||rec.needsDeep&&!rec.verified){
      if(!lines)lines=await previewEngine.search(m.before,Math.min(3,legal.size),1200,depth);
      if(!valid())return;
      if(lines.length){let played=lines.find(x=>x.pv[0]===uci(m));if(!played)played=(await previewEngine.search(m.before,1,1200,depth,uci(m)))[0];
        if(!valid())return;if(played){let v=scored(m.before,uci(m),lines,played,depth);
          if(v.needsDeep&&$('deep-grades').checked){const checked=await verifyGrade(m.before,uci(m),previewEngine,valid,lines,played);if(!valid())return;v=checked||v;}
          rec={color:m.color,...v,fen:m.after,ply:i+1};records=[...records.filter(r=>r.ply!==i+1),rec];save();}}
    }
    ownPreview={board:b,move:m,arrows:top.map(([u])=>u),colors};
    $('own-review-info').textContent='Сыгранный ход '+m.san+': '+(p==null?'нет вероятности':(100*p).toFixed(1)+'%')+' · Maia Elo '+elo+' · Stockfish: '+(rec?.category||'оценка ожидается')+(rec?.reason?' · '+rec.reason:'')+' · '+top.map(([u,p])=>u+' '+(100*p).toFixed(1)+'%').join(' · ');
    $('own-review').textContent='Вернуться к партии';render();
  }catch(e){if(g===ownRequest)$('own-review-info').textContent='Ошибка анализа Maia: '+e.message;}
};
$('maia-play').onclick=()=>{
  if($('play-mode').value==='opponent'&&$('style').value==='Human'&&!editing&&game.turn()!==mySide()&&botChoice&&maiaFen===game.fen()){
    const u=botChoice.u;botChoice=null;$('maia-play').hidden=true;
    if(game.moves({verbose:true}).some(m=>uci(m)===u))play({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});
  }
};
let activeAnalysis=0, autoTimer, autoTimerPending=false, progressRows={};
function paintProgress(){
  for(const [id,v] of Object.entries(progressRows)){
    const elapsed=(v.end||performance.now())-v.start;
    const percent=v.done?100:v.total?Math.min(95,Math.floor(elapsed/v.total*100)):null;
    const pct=v.steps?Math.round(v.count/v.steps*100):percent;
    $(id+'-bar').style.width=(pct??35)+'%';
    $(id+'-time').textContent=(v.error?'Ошибка':v.done?'100%':pct===null?'…':'≈'+pct+'%')+' · '+(elapsed/1000).toFixed(2)+'с'+(!v.end&&v.total?' / ≈'+(v.total/1000).toFixed(1)+'с':'')+(v.note?' · '+v.note:'');
  }
  $('auto-indicator').textContent=$('auto').checked?'● AUTO':'○ MANUAL';
  $('cache-count').textContent='Кеш: '+moveCache.size+'/600';
}
function clearProgress(){progressRows={};for(const id of ['sf-progress','maia-progress','class-progress','arrow-progress']){$(id+'-row').hidden=true;$(id+'-bar').style.width='0%';}paintProgress();}
function startProgress(id,total=0,steps=0){$(id+'-row').hidden=false;progressRows[id]={start:performance.now(),total,steps,count:0};paintProgress();}
function finishProgress(id,note=''){const v=progressRows[id];if(v){v.end=performance.now();v.done=true;v.note=note;paintProgress();}}
function failProgress(){for(const v of Object.values(progressRows))if(!v.end){v.end=performance.now();v.error=true;}paintProgress();}
function queueAuto(){clearTimeout(autoTimer);autoTimerPending=false;if($('auto').checked&&!editing&&!resultOf(game)){autoTimerPending=true;autoTimer=setTimeout(()=>{autoTimerPending=false;if($('auto').checked&&!editing&&!resultOf(game))analyse();},100);}}
let lastTick=performance.now();setInterval(()=>{const now=performance.now(),dt=now-lastTick;lastTick=now;if(document.visibilityState==='visible'&&$('adaptive-mode').checked){lagScore=dt>230&&dt<2000?Math.min(8,lagScore+2):Math.max(0,lagScore-.2);if(lagScore>=5&&!autoLight){autoLight=true;invalidateBranch();branchBusy=false;reviewGen++;reviewer.cancel();$('adaptive-status').textContent='Адаптация: временно снижена фоновая нагрузка';}else if(lagScore===0&&autoLight){autoLight=false;$('adaptive-status').textContent='Обычная нагрузка';}}if(activeAnalysis||branchBusy)paintProgress();if(Math.floor(now/1000)!==Math.floor((now-dt)/1000)){for(const e of [reviewer,tacticEngine,previewEngine])e.releaseIdle(lightMode()?5000:45000);}},100);
const positionCache=new Map();
let branchJob=0, branchBusy=false;
function invalidateBranch(){branchJob++;tacticEngine.cancel();}
function legalCandidateLines(fen,lines){
  const legal=new Set(new Chess(fen).moves({verbose:true}).map(uci));const seen=new Set();
  return lines.filter(x=>legal.has(x.pv[0])&&!seen.has(x.pv[0])&&seen.add(x.pv[0]));
}
function publishStats(stats,top){
  if(top)latestTop=top;
  latestStats={depth:stats?.depth||top?.depth||0,nps:stats?.nps||top?.nps||0};
  $('engine-stats').hidden=!$('show-nps').checked;
  $('engine-stats').textContent='Depth '+latestStats.depth+' · '+(latestStats.nps?Math.round(latestStats.nps).toLocaleString('ru-RU')+' NPS':'NPS —');
  if(top&&$('show-eval').checked){
    const cp=top.cp*(game.turn()==='w'?1:-1);
    $('fill').style.width=100/(1+Math.exp(-cp/350))+'%';
    $('status').textContent=(top.mate!==null?'Mate '+top.mate:(cp/100).toFixed(2))+' · depth '+top.depth+(activeAnalysis?' · анализ…':'');
  }else $('status').textContent=activeAnalysis?'Анализ · depth '+latestStats.depth:'Готово';
}
function provisionalGrade(fen,lines,line){
  if(!gradesEnabled())return null;
  // For non-top lines, compare scores only at a common reported depth.
  if(line!==lines[0]&&line.depth!==lines[0].depth)return null;
  if(facts(fen,line.pv[0]).legal===1)return 'Forced';
  if(line.depth<5)return line===lines[0]?'Best':null;
  return cached(fen,line.depth,line.pv[0])?.verified?cached(fen,line.depth,line.pv[0]).category:classifyLine(fen,lines,line);
}
function setGrade(fen,u,grade){if(grade){tacticGrades.set(fen+'|'+u,grade);if(fen===tacticFen)arrowColors[u]=gradeColor(grade);}}
function publishLines(fen,lines,maiaReady,source,gradingLines=lines){
  if(!lines.length&&!maiaReady)return;
  const byMove=new Map(lines.map(x=>[x.pv[0],x]));
  tacticFen=fen;
  if(gradesEnabled())for(const line of gradingLines){const grade=provisionalGrade(fen,gradingLines,line);setGrade(fen,line.pv[0],grade);}
  const count=+$(game.turn()==='w'?'wa':'ba').value;
  const previous=new Map(candidates.map(x=>[x.u,x]));
  const pool=maiaReady?maiaChoices.map(([u,prob])=>({u,prob,pv:byMove.get(u)?.pv||previous.get(u)?.pv||[u]})):lines.slice(0,count).map(x=>({u:x.pv[0],pv:x.pv}));
  arrows=pool.map(x=>x.u);updateCandidates(fen,pool,source);
}
function savePosition(key,lines){
  if(!$('use-cache').checked)return;positionCache.delete(key);positionCache.set(key,lines.map(x=>({...x,pv:[...x.pv]})));
  if(positionCache.size>64)positionCache.delete(positionCache.keys().next().value);
}
async function classifyBranch(refreshReplies=true){
  if(activeAnalysis||lightMode()||!$('tactical-view').checked||editing||ownPreview)return;
  const job=++branchJob,g=generation,fen=tacticFen,root=selectedRoot;
  tacticEngine.cancel();branchBusy=false;
  const valid=()=>job===branchJob&&g===generation&&root===selectedRoot&&fen===tacticFen&&!editing&&$('tactical-view').checked;
  let steps=getSteps();if(!steps.length)return;
  branchBusy=true;
  try{
    const first=steps[0], after=new Chess(first.after);
    if(refreshReplies&&+ $('pv-length').value>1&&!after.isGameOver()){
      if(replyRoot!==root){replyRoot=root;replies=[];chosenReply='';replyManual=false;}
      const original=candidates.find(x=>x.u===root)?.pv?.slice(1)||[];
      if(original.length&&!replies.length){replies=[{pv:original}];chosenReply=original[0];renderTacticPanel();}
      const updateReplies=lines=>{
        if(!valid())return;lines=legalCandidateLines(first.after,lines);if(!lines.length)return;
        replies=lines.map(x=>x.pv[0]===original[0]&&original.length>x.pv.length?{...x,pv:original}:x);
        if(original.length&&!replies.some(x=>x.pv[0]===original[0]))replies.unshift({pv:original});
        replyRoot=root;
        if(!chosenReply||!replies.some(x=>x.pv[0]===chosenReply))chosenReply=replies[0].pv[0];
        if(gradesEnabled())for(const line of lines)setGrade(first.after,line.pv[0],provisionalGrade(first.after,lines,line));
        renderTacticPanel();drawArrows();
      };
      startProgress('class-progress',550);
      const lines=await tacticEngine.search(first.after,Math.min(2,after.moves().length),550,Math.min(numberSetting('depth'),16),'',25000,{onUpdate:liveEnabled()?updateReplies:undefined});
      if(!valid())return;updateReplies(lines);finishProgress('class-progress','ответы');
    }
    if(!gradesEnabled()||!valid())return;
    const picked=cached(fen,numberSetting('depth'),root);
    if(picked?.needsDeep&&$('deep-grades').checked&&!picked.verified&&!picked.deepTried){
      const b=new Chess(fen),d=numberSetting('depth'),lines=await tacticEngine.search(fen,Math.min(3,b.moves().length),Math.min(900,budget()),d);
      if(!valid())return;
      const p=lines.find(x=>x.pv[0]===root);
      if(p){const checked=await verifyGrade(fen,root,tacticEngine,valid,lines,p);if(!valid())return;if(checked){setGrade(fen,root,checked.category);renderTacticPanel();drawArrows();}}
    }
    steps=getSteps();if(steps.length<2)return;
    startProgress('class-progress',0,steps.length-1);
    for(const step of steps.slice(1)){
      if(!valid())return;
      const existing=cached(step.before,numberSetting('depth'),step.u);
      if(existing?.depth>=8)setGrade(step.before,step.u,existing.category);
      else if(!tacticGrades.has(gradeKey(step))){
        const d=Math.min(numberSetting('depth'),16);
        const legal=new Chess(step.before).moves().length;
        const lines=await tacticEngine.search(step.before,Math.min(2,legal),550,d);
        if(!valid())return;
        if(!lines.length)continue;
        let played=lines.find(x=>x.pv[0]===step.u);
        if(!played){played=(await tacticEngine.search(step.before,1,400,d,step.u))[0];if(!valid())return;}
        if(played){
          const v=scored(step.before,step.u,lines,played,d);setGrade(step.before,step.u,v.category);
        }
      }
      if(progressRows['class-progress'])progressRows['class-progress'].count++;
      renderTacticPanel();drawArrows();paintProgress();
    }
    if(valid())finishProgress('class-progress');
  }catch(e){if(valid()){console.warn('Branch analysis:',e.message);finishProgress('class-progress','не все ходы оценены');}}
  finally{if(job===branchJob){branchBusy=false;scheduleReview();}}
}
async function analyse(){
  clearTimeout(autoTimer);autoTimerPending=false;
  analysis.cancel();invalidateBranch();branchBusy=false;
  if(reviewBusy){reviewGen++;reviewer.cancel();}
  const g=++generation;
  clearProgress();clearTactics();
  if(editing||!!resultOf(game)){activeAnalysis=0;arrows=[];arrowColors={};drawArrows();return;}
  activeAnalysis=g;configureEngines();
  arrows=[];arrowColors={};botChoice=null;maiaChoices=[];$('maia-play').hidden=true;$('maia-info').textContent='';drawArrows();
  const fen=game.fen(),style=$('style').value,count=+$(game.turn()==='w'?'wa':'ba').value,depth=numberSetting('depth'),ms=budget();
  const isBot=style==='Human'&&$('play-mode').value==='opponent'&&game.turn()!==mySide(),level=personality();
  const legal=game.moves({verbose:true}),multipv=Math.min(legal.length,Math.max(isBot&&level>0?4:1,gradesEnabled()?2:1,lightMode()?1:count));
  const key=[fen,depth,ms,multipv].join('|');
  let baseline=[],maiaReady=false,mainDone=false,policy=new Map();
  const valid=()=>g===generation&&game.fen()===fen&&!editing;
  let maiaTask=Promise.resolve();
  $('status').textContent='Анализ…';
  if(style==='Human'&&($('play-mode').value!=='opponent'||game.turn()!==mySide())){
    startProgress('maia-progress');$('maia-info').textContent='Maia 3 анализирует…';
    maiaTask=predictMaia(fen,+$('elo').value,trail.slice(-8).map(m=>m.before),valid).then(result=>{
      if(!valid())return;
      const set=new Set(legal.map(uci));
      policy=new Map([...result.moves].filter(([u])=>set.has(u)).sort((a,b)=>b[1]-a[1]));maiaChoices=[...policy].slice(0,count);maiaFen=fen;maiaReady=maiaChoices.length>0;
      $('maia-info').textContent=maiaChoices.map(([u,p])=>u+' '+(100*p).toFixed(1)+'%').join(' · ');
      $('maia-play').hidden=true;
      finishProgress('maia-progress');
      if(liveEnabled()||mainDone)publishLines(fen,baseline,maiaReady,'Maia · вероятные ходы');
    }).catch(e=>{if(valid()){finishProgress('maia-progress','ошибка');$('maia-info').textContent='Maia недоступна: '+e.message;}});
  }else if(style==='Human')$('maia-info').textContent='Ваш ход; Stockfish анализирует позицию.';
  try{
    let r=$('use-cache').checked?positionCache.get(key):null;
    if(r?.length&&liveEnabled()){baseline=legalCandidateLines(fen,r);publishLines(fen,baseline,maiaReady,'Кеш · предварительно');publishStats(baseline[0],baseline[0]);}
    startProgress('sf-progress',ms);
    const update=(lines,stats)=>{
      if(!valid()||!liveEnabled())return;
      baseline=legalCandidateLines(fen,lines);if(!baseline.length)return;
      publishLines(fen,baseline,maiaReady,maiaReady?'Maia · оценка уточняется':style==='Human'?'Stockfish · предварительно':'Stockfish · поиск');
      publishStats(stats,baseline[0]);
    };
    const complete=r?.length>=multipv&&r.every(x=>x.depth>=depth);
    if(!complete)r=await analysis.search(fen,multipv,ms,depth,'',25000,{onUpdate:update,hash:hashSize()});
    if(!valid())return;
    r=legalCandidateLines(fen,r);if(!r.length)throw Error('Нет вариантов Stockfish');
    baseline=r;mainDone=true;savePosition(key,r);finishProgress('sf-progress',(complete?'кеш · ':'')+'depth '+r[0].depth);
    if(gradesEnabled())for(const line of baseline){const v=scored(fen,line.pv[0],baseline,line,depth);setGrade(fen,line.pv[0],v.category);}
    publishLines(fen,r,maiaReady,maiaReady?'Maia · варианты':style==='Human'?'Stockfish · варианты':'Stockfish · варианты',baseline);
    publishStats(baseline[0],baseline[0]);
    await maiaTask;
    if(!valid())return;
    if(isBot){
      $('maia-info').textContent='Trickster проверяет характер хода…';
      let checked=[],hunted=new Map();
      if(level>0&&maiaReady){
        const roots=candidateRoots(fen,policy,baseline,lightMode()?Math.min(30,level):level);
        if(roots.some(u=>!baseline.some(x=>x.pv[0]===u))){
          const screenMs=Math.min(lightMode()?750:level>=90?2300:1800,Math.max(650,ms));
          startProgress('class-progress',screenMs);
          try{checked=await analysis.search(fen,roots.length,screenMs,Math.min(depth,18),roots.join(' '),25000,{hash:hashSize()});}catch(e){if(!valid())return;}
          if(!valid())return;finishProgress('class-progress','проверка характера');
        }
      }
      if(!valid())return;
      if(maiaReady&&level>=50&&$('deep-grades').checked&&!lightMode()){
        const extra=Math.min(level>=90?4500:level>=70?3200:1900,Math.max(900,ms+500));
        startProgress('class-progress',extra);
        try{hunted=await huntTrickster({fen,policy,baseline,screened:checked,intensity:level,elo:+$('elo').value,budgetMs:extra,depth:Math.min(30,Math.max(22,depth+4)),
          valid:()=>valid()&&!lightMode(),
          search:(f,c,t,d,roots)=>analysis.search(f,c,t,d,roots,25000,{hash:hashSize()}),
          predict:(f,prior)=>predictMaia(f,+$('elo').value,prior,valid),
          onProgress:msg=>{if(valid())$('maia-info').textContent='Trickster · '+msg;}
        });}catch(e){if(!valid())return;}
        if(!valid())return;finishProgress('class-progress','охота за тактикой');
      }
      botChoice=chooseTrickster(fen,policy,baseline,checked,maiaReady?level:0,hunted);
      if(botChoice){
        if(!botChoice.line&&(gradesEnabled()||$('tactical-view').checked)){
          const known=baseline.find(x=>x.pv[0]===botChoice.u);
          if(known)botChoice.line=known;
          else try{const [p]=await analysis.search(fen,1,Math.min(800,ms),depth,botChoice.u);if(!valid())return;if(p)botChoice.line=p;}catch{if(!valid())return;}
        }
        maiaFen=fen;
        const u=botChoice.u;maiaChoices=[[u,policy.get(u)||0],...maiaChoices.filter(x=>x[0]!==u)].slice(0,count);maiaReady=true;
        const lineMap=new Map([...baseline,...checked].map(x=>[x.pv[0],x]));if(botChoice.line)lineMap.set(u,botChoice.line);
        const evaluated=[...lineMap.values()];
        if(gradesEnabled()&&botChoice.line){const h=botChoice.hunt;const v=h?.safe?scored(fen,u,h.lines,h.line,depth,h.options):scored(fen,u,baseline,botChoice.line,depth);setGrade(fen,u,v.category);}
        publishLines(fen,evaluated,true,'Trickster · выбранный ход',baseline);
        if(gradesEnabled()&&botChoice.hunt?.verified){setGrade(fen,u,botChoice.hunt.category);renderTacticPanel();drawArrows();}
        $('maia-info').textContent=(policy.size?'Trickster: '+botChoice.reason+' · Maia '+(100*botChoice.prob).toFixed(1)+'%':'Maia недоступна; резервный Stockfish')+(botChoice.line?' · '+promotionLabel(botChoice.line):'');
        $('maia-play').hidden=false;
      }
    }
    if(!isBot&&maiaReady&&!lightMode()&&(gradesEnabled()||$('tactical-view').checked)){
      const missing=maiaChoices.filter(([u])=>!baseline.some(x=>x.pv[0]===u));
      if(missing.length){
        startProgress('class-progress',0,missing.length);
        const check=async([u],engine)=>{
          const cachedValue=cached(fen,depth,u);if(cachedValue)setGrade(fen,u,cachedValue.category);
          const onUpdate=(lines)=>{
            if(!valid()||!liveEnabled()||!lines[0])return;
            const c=candidates.find(x=>x.u===u);if(c)c.pv=lines[0].pv;
            renderTacticPanel();drawArrows();
          };
          const p=(await engine.search(fen,1,Math.min(1000,ms),depth,u,25000,{onUpdate,hash:hashSize()}))[0];
          if(!valid())return;
          if(p){if(gradesEnabled()){const v=scored(fen,u,baseline,p,depth);setGrade(fen,u,v.category);}const c=candidates.find(x=>x.u===u);if(c)c.pv=p.pv;}
          if(progressRows['class-progress'])progressRows['class-progress'].count++;
          renderTacticPanel();drawArrows();paintProgress();
        };
        if(!lightMode()&&$('parallel-checks').checked&&(navigator.hardwareConcurrency||1)>=4){for(let i=0;i<missing.length;i+=2)await Promise.all(missing.slice(i,i+2).map((x,j)=>check(x,j?tacticEngine:analysis)));}
        else for(const x of missing)await check(x,analysis);
        if(valid())finishProgress('class-progress');
      }
    }
    if(!valid())return;
    startProgress('arrow-progress');renderTacticPanel();drawArrows();finishProgress('arrow-progress');
  }catch(e){if(valid()){failProgress();$('status').textContent='Ошибка анализа: '+e.message;}}
  finally{if(activeAnalysis===g){activeAnalysis=0;if(baseline.length&&valid())publishStats(baseline[0],baseline[0]);if(valid()){void (async()=>{await drainReview();if(valid())await classifyBranch();})();}else scheduleReview();}}
}

let reviewBusy=false, reviewTimer, reviewFailed=new Set();
function scheduleReview(){
 clearTimeout(reviewTimer);
 if(gradesEnabled()&&$('background-review').checked&&!lightMode())reviewTimer=setTimeout(drainReview,180);
}
async function drainReview(){
 if(!gradesEnabled()||!$('background-review').checked||lightMode()||reviewBusy||branchBusy||editing||activeAnalysis||autoTimerPending)return;
 const i=trail.length-1;if(i<0)return;
 const m=trail[i],fen=m.before,u=uci(m),g=reviewGen,valid=()=>g===reviewGen&&trail[i]===m&&!activeAnalysis&&!editing;
 const existing=records.find(r=>r.ply===i+1&&r.fen===m.after);
 if(existing&&(!existing.needsDeep||existing.verified||!$('deep-grades').checked||existing.deepTried))return;
 if(reviewFailed.has(fen+u))return;
 reviewBusy=true;
 try{
  let v=existing||cached(fen,numberSetting('depth'),u);
  if(!v||v.needsDeep&&$('deep-grades').checked){
   const b=new Chess(fen),d=numberSetting('depth'),r=await reviewer.search(fen,Math.min(3,b.moves().length),Math.min(1200,budget()),d);
   if(!valid()||!r.length)return;
   let p=r.find(x=>x.pv[0]===u);if(!p){p=(await reviewer.search(fen,1,Math.min(1200,budget()),d,u))[0];if(!valid()||!p)return;}
   v=scored(fen,u,r,p,d);
   if(valid()){records=[...records.filter(x=>x.ply!==i+1),{color:m.color,...v,fen:m.after,ply:i+1}];$('review').textContent=m.san+' — '+v.category+' · '+(v.reason||reasons[v.category])+' · предварительно';save();renderStats();}
   if(v.needsDeep&&$('deep-grades').checked){const better=await verifyGrade(fen,u,reviewer,valid,r,p);if(!valid())return;v={...(better||v),deepTried:true};}
  }
  if(!valid()||!v)return;
  records=[...records.filter(r=>r.ply!==i+1),{color:m.color,...v,fen:m.after,ply:i+1}];
  $('review').textContent=m.san+' — '+v.category+' · '+(v.reason||reasons[v.category])+(v.verified?' · проверено':' · предварительно');save();renderStats();
 }catch(e){if(valid()){reviewFailed.add(fen+u);if(reviewFailed.size>64)reviewFailed.delete(reviewFailed.values().next().value);}}
 finally{reviewBusy=false;if(trail.at(-1)!==m)scheduleReview();}
}
$('undo').onclick = () => {
  let fen = game.fen();
  if (game.undo()) {
    trail.pop();
    records = records.filter((r) => r.ply ? r.ply <= trail.length : r.fen !== fen);
    last = trail.at(-1) || null;
    changed();
  }
};
$('flip').onclick = () => {
  closeOwnPreview();
  activeAnimations.forEach((animation) => animation.cancel());
  board.classList.remove('result-animate');flipped = !flipped;savePreferences();
  render();
  renderTacticPanel();drawArrows();
  if($('play-mode').value==='opponent'){botChoice=null;$('maia-play').hidden=true;if($('auto').checked)analyse();}
};
$('reset').onclick = () => {
  reviewGen++; reviewer.cancel(); reviewFailed.clear();
  game.reset();
  trail=[];
  records = [];
  last = null;
  selected = null;
  changed();
};
$('analyse').onclick = analyse;
$('practice').onclick=()=>{practiceHidden=!practiceHidden;$('practice').textContent=practiceHidden?'Показать подсказки':'Скрыть подсказки · тренировка';$('maia-info').hidden=practiceHidden;$('status').hidden=practiceHidden;$('eval').hidden=practiceHidden||!$('show-eval').checked;renderTacticPanel();drawArrows();};
$('play-mode').onchange=()=>{if($('play-mode').value==='opponent')$('style').value='Human';savePreferences();renderPersonality();closeOwnPreview();generation++;analysis.cancel();arrows=[];arrowColors={};botChoice=null;maiaChoices=[];$('maia-play').hidden=true;selected=null;render();analyse();};
for (const id of ['style', 'elo', 'depth', 'wa', 'ba'])
  $(id).onchange = ()=>{renderPersonality();if($('style').value==='Engine'&&$('play-mode').value==='opponent')$('play-mode').value='free';savePreferences();analyse();};
$('quality-preset').onchange=()=>{$('depth').value=$('quality-preset').value;savePreferences();analyse();};
$('auto').onchange = () => {
  savePreferences();
  if ($('auto').checked) analyse();
  else {
    clearTimeout(autoTimer);autoTimerPending=false;activeAnalysis=0;clearProgress();
    generation++;
    analysis.cancel();invalidateBranch();branchBusy=false;
    $('status').textContent = 'Автоанализ выключен';
  }
};
function syncFen() {
  let rows = [];
  for (let y = 8; y >= 1; y--) {
    let row = '',
      empty = 0;
    for (let f of files) {
      let p = draft[f + y];
      if (!p) {
        empty++;
        continue;
      }
      if (empty) {
        row += empty;
        empty = 0;
      }
      row += p.color === 'w' ? p.type.toUpperCase() : p.type;
    }
    if (empty) row += empty;
    rows.push(row);
  }
  $('fen').value = rows.join('/') + ' ' + turn + ' - - 0 1';
}
$('edit').onclick = () => {
  cancelPromotion();closeOwnPreview();
  
  editing = !editing;
  $('editor').hidden = !editing;
  $('edit').setAttribute('aria-expanded', String(editing));
  if (editing) {
    analysis.cancel();invalidateBranch();branchBusy=false;clearTactics();
    reviewer.cancel();
    generation++;activeAnalysis=0;clearProgress();
    reviewGen++;
    draft = {};
    for (let i = 0; i < 64; i++) {
      let s = square(i),
        p = game.get(s);
      if (p) draft[s] = p;
    }
    turn = game.turn();
    $('fen').value = game.fen();
    $('editor-error').textContent = '';
    $('review').textContent = '';
    $('status').textContent = 'Редактирование позиции';
    $('fill').style.width = '50%';
    arrows = []; arrowColors={};
  } else {
    $('status').textContent = !!resultOf(game) ? 'Партия завершена' : 'Готово';
    if ($('auto').checked) analyse();
  }
  render();
  if(!editing)scheduleReview();
};
$('clear').onclick = () => {
  draft = {};
  syncFen();
  render();
};
$('turn').onclick = () => {
  turn = turn === 'w' ? 'b' : 'w';
  syncFen();
};
$('load').onclick = () => {
  try {
    game.load($('fen').value.trim());
    reviewGen++; reviewer.cancel(); reviewFailed.clear();
    trail=[];
    editing = false;
    $('editor').hidden = true;
    $('edit').setAttribute('aria-expanded', 'false');
    records = [];
    last = null;
    selected = null;
    changed();
  } catch (e) {
    $('editor-error').textContent = e.message;
  }
};
$('branch-select').onchange=()=>{selectedRoot=$('branch-select').value;chosenByUser=true;clearReplies();renderTacticPanel();drawArrows();classifyBranch();};
$('reply-select').onchange=()=>{chosenReply=$('reply-select').value;replyManual=true;renderTacticPanel();drawArrows();classifyBranch(false);};
$('view-both').onclick=()=>{arrowSide='both';savePreferences();renderTacticPanel();drawArrows();};
$('view-own').onclick=()=>{arrowSide='own';savePreferences();renderTacticPanel();drawArrows();};
$('view-opponent').onclick=()=>{arrowSide='opponent';savePreferences();renderTacticPanel();drawArrows();};
$('maia-threads').disabled=globalThis.crossOriginIsolated!==true;
$('thread-info').textContent='Stockfish: 1 поток на движок · Maia: '+maiaThreads()+' поток(а)'+(globalThis.crossOriginIsolated===true?'':' · браузер без изоляции');
let screenLock=null, wakePending=false, wakeEpoch=0;
function wakeStatus(text){$('wake-status').textContent=text;}
function releaseScreenLock(){
  wakeEpoch++;
  const held=screenLock;screenLock=null;
  if(held&&!held.released)held.release().catch(()=>{});
}
async function ensureScreenLock(){
  if(!$('keep-screen').checked){releaseScreenLock();wakeStatus('');return;}
  if(!navigator.wakeLock){wakeStatus('Браузер не поддерживает удержание экрана.');return;}
  if(document.visibilityState!=='visible'||wakePending||(screenLock&&!screenLock.released))return;
  const epoch=wakeEpoch;wakePending=true;
  try{
    const lock=await navigator.wakeLock.request('screen');
    if(epoch!==wakeEpoch||!$('keep-screen').checked||document.visibilityState!=='visible'){
      await lock.release().catch(()=>{});return;
    }
    screenLock=lock;wakeStatus('Экран активен, пока сайт открыт.');
    lock.addEventListener('release',()=>{
      if(screenLock===lock){screenLock=null;wakeStatus('Удержание экрана приостановлено системой.');}
    });
  }catch{wakeStatus('Система не разрешила удерживать экран.');}
  finally{wakePending=false;if(epoch!==wakeEpoch&&$('keep-screen').checked&&document.visibilityState==='visible')void ensureScreenLock();}
}
function resumeScreen(){if(document.visibilityState==='visible'){void ensureScreenLock();arrowKey=undefined;drawArrows();}else releaseScreenLock();}
document.addEventListener('visibilitychange',resumeScreen);
window.addEventListener('pageshow',resumeScreen);
window.addEventListener('focus',resumeScreen);
window.addEventListener('pagehide',releaseScreenLock);
document.addEventListener('pointerdown',()=>{void ensureScreenLock();},{passive:true});
for(const id of settingsIds)$(id).onchange=()=>{
  savePreferences();renderPersonality();if(id==='promotion-advice')return;if(id==='quiet-mode'||id==='adaptive-mode'){reviewGen++;reviewer.cancel();invalidateBranch();branchBusy=false;if(id==='adaptive-mode'&&!$('adaptive-mode').checked){autoLight=false;lagScore=0;$('adaptive-status').textContent='';}}if(id==='background-review'){reviewGen++;reviewer.cancel();scheduleReview();return;}if(id==='keep-screen'){void ensureScreenLock();return;}configureEngines();
  $('thread-info').textContent='Stockfish: 1 поток на движок · Maia: '+maiaThreads()+' поток(а)'+(globalThis.crossOriginIsolated===true?'':' · браузер без изоляции');
  if(id==='show-eval'||id==='show-nps'){applyVisibility();return;}
  if(id==='pv-length'||id==='tactical-view'){if(!$('tactical-view').checked){arrowSide='both';savePreferences();}renderTacticPanel();drawArrows();if(!activeAnalysis){invalidateBranch();branchBusy=false;classifyBranch();}return;}
  if(id==='classify-live'&&!gradesEnabled()){reviewGen++;reviewer.cancel();tacticGrades.clear();arrowColors={};renderTacticPanel();drawArrows();}
  if(id==='use-cache'&&!$('use-cache').checked){positionCache.clear();maiaPredictions.clear();moveCache.clear();flushCache();}
  if($('auto').checked||activeAnalysis)analyse();else{renderTacticPanel();drawArrows();}
};
$('trickster-intensity').oninput=renderPersonality;
for(const id of ['sound-enabled','move-animation','sound-volume'])$(id).onchange=()=>{applyAppearance();savePreferences();if(id==='sound-enabled'&&$('sound-enabled').checked)unlockSound();};
$('sound-volume').oninput=()=>{applyAppearance();savePreferences();};
applyAppearance();
renderPersonality();configureEngines();applyVisibility();
void ensureScreenLock();
render();
$('status').textContent = 'Готово';
queueAuto();scheduleReview();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker
    .register('./sw.js', { updateViaCache: 'none' })
    .catch(() => {});
}


