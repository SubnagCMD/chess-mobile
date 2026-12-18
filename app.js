import { Maia3 } from './maia/lib/index.web.js';
import { Chess } from './vendor/chess-1.4.0.js';
import { Engine } from './engine.js?v=3.0.0';
import { buildSteps } from './tactics.js?v=3.0.0';
import { sound, unlockSound } from './sound.js?v=3.0.0';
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
  records = [], trail = [], reportGen = 0;
try {
  let s = JSON.parse(localStorage.getItem('chess-mobile'));
  if (s) {
    game.load(s.fen);
    if (s.pgn) { const restored = new Chess(); restored.loadPgn(s.pgn); if (restored.fen() === s.fen) game = restored; }
    trail = game.history({verbose:true});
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
      JSON.stringify({ fen: game.fen(), pgn: game.pgn(), records }),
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
let activeAnimations = [];
let candidates=[], selectedRoot='', chosenByUser=false, tacticGrades=new Map(), tacticFen='', arrowSide='both';
let latestStats={}, latestTop=null;
let replies=[], replyRoot='', chosenReply='', replyManual=false;
function clearReplies(){replies=[];replyRoot='';chosenReply='';replyManual=false;}
const settingsKey='chm-settings-v3';
const settingsIds=['live-updates','tactical-view','show-eval','classify-live','show-nps','use-cache','parallel-checks','hash-size','time-limit','pv-length','maia-threads','keep-screen'];
try {const prefs=JSON.parse(localStorage.getItem(settingsKey)||'{}');for(const id of settingsIds){const el=$(id);if(prefs[id]!==undefined){if(el.type==='checkbox')el.checked=!!prefs[id];else el.value=String(prefs[id]);}}} catch{}
function savePreferences(){try{localStorage.setItem(settingsKey,JSON.stringify(Object.fromEntries(settingsIds.map(id=>[id,$(id).type==='checkbox'?$(id).checked:$(id).value]))));}catch{}}
function liveEnabled(){return $('live-updates').checked;}
function gradesEnabled(){return $('classify-live').checked;}
function hashSize(){return Math.max(8,Math.min(128,+$('hash-size').value||32));}
function budget(){return Math.max(300,Math.min(12000,+$('time-limit').value||4000));}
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
  const enabled=$('tactical-view').checked&&!editing&&!ownPreview;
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
  const steps=getSteps(), list=$('tactic-steps');
  const signature=JSON.stringify([arrowSide,flipped,steps.map(x=>[x.u,x.ply,tacticGrades.get(gradeKey(x))||'',x.description])]);
  if(list.dataset.key!==signature){
    list.dataset.key=signature;list.replaceChildren();
    if(!steps.length){const empty=document.createElement('small');empty.textContent='Продолжение появится по мере расчёта.';list.append(empty);}
    for(const step of steps){
      const row=document.createElement('div');row.className='tactic-step';
      const own=step.color===mySide();row.classList.toggle('step-muted',arrowSide!=='both'&&(own?arrowSide!=='own':arrowSide!=='opponent'));
      const grade=tacticGrades.get(gradeKey(step));const number=document.createElement('span');number.className='step-number';number.textContent=step.ply;number.style.background=gradeColor(grade);
      const text=document.createElement('div');const name=document.createElement('strong');name.textContent=step.san+' · '+(own?'Вы':'Ответ');const desc=document.createElement('small');desc.textContent=step.description+(grade?' · '+grade:' · без оценки');text.append(name,desc);row.append(number,text);list.append(row);
    }
  }
  $('engine-stats').hidden=!$('show-nps').checked;
  $('engine-stats').textContent=latestStats.depth?'Depth '+latestStats.depth+' · '+(latestStats.nps?Math.round(latestStats.nps).toLocaleString('ru-RU')+' NPS':'NPS —'):'Depth — · NPS —';
}
function applyVisibility(){
  $('eval').hidden=!$('show-eval').checked;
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
  }
  const shown = ownPreview ? ownPreview.board : game;
  const side = shown.turn();
  const check = !editing && shown.isCheck();
  const mate = check && shown.isCheckmate();
  const legal = new Set(
    !editing && !ownPreview && selected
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
    cell.classList.toggle(
      'winner',
      mate && piece?.type === 'k' && piece.color !== side,
    );
    cell.classList.toggle('legal', legal.has(s));
    cell.classList.toggle('occupied', Boolean(piece));
    cell.setAttribute(
      'aria-label',
      piece
        ? s +
            ', ' +
            names[piece.type] +
            (piece.color === 'w' ? ', белые' : ', чёрные')
        : s,
    );
    cell.setAttribute('aria-pressed', String(!editing && s === selected));
    image.hidden = !piece;
    if (piece) {
      const src = './assets/' + piece.color + piece.type + '.svg';
      if (image.getAttribute('src') !== src) image.src = src;
    }
    const rank = cell.querySelector('.rank');
    const file = cell.querySelector('.file');
    if (rank) rank.textContent = s[1];
    if (file) file.textContent = s[0];
  });
  if (move && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    animatePiece(move.from, move.to);
    if (move.flags.includes('k'))
      animatePiece('h' + move.to[1], 'f' + move.to[1]);
    if (move.flags.includes('q'))
      animatePiece('a' + move.to[1], 'd' + move.to[1]);
  }
  renderTacticPanel();drawArrows();
  const n = $('show-eval').checked ? material(shown) : 0;
  $('turn-label').textContent = ownPreview ? 'Разбор вашего хода: '+ownPreview.move.san : editing
    ? 'Редактор позиции'
    : mate
      ? 'Мат'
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
  $('analyse').disabled = editing;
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
          ((x - a) * 100) / 0.9 +
          '%, ' +
          ((y - b) * 100) / 0.9 +
          '%)',
      },
      { transform: 'none' },
    ],
    { duration: 175, easing: 'cubic-bezier(.2,.7,.3,1)' },
  );
  activeAnimations.push(animation);
  function cleanup() {
    cell.classList.remove('moving');
    activeAnimations = activeAnimations.filter((item) => item !== animation);
  }
  animation.onfinish = animation.oncancel = cleanup;
}

function drawArrows(){
  let display=[];
  if(!editing){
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

const categories = ['Brilliant','Great','Best','Excellent','Good','Inaccuracy','Mistake','Miss','Blunder'];
const iconColors = ['#20d5ef','#4285ed','#81b64c','#4ade80','#a3a3a3','#eab308','#f97316','#e85b35','#ef4444'];
const symbols = ['!!','!','★','✓','✓','?!','?','×','??'];
function badge(category) {
  const i = categories.indexOf(category), el = document.createElement('span');
  el.className = 'move-badge'; el.style.background = iconColors[i] || '#777';
  el.textContent = symbols[i] || '…'; el.title = category; return el;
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
let statsKey = "";
function renderStats() {
  const mine=records.filter(r=>r.color===mySide() && Number.isFinite(r.quality));
  const total=trail.filter(m=>m.color===mySide()).length;
  const accuracy=mine.length ? (100*mine.reduce((sum,r)=>sum+r.quality,0)/mine.length).toFixed(1)+"%" : "—";
  const elo=estimateElo(mine), acpl=mine.length?Math.round(mine.reduce((n,r)=>n+r.cp,0)/mine.length):'—';
  $("live-accuracy").textContent="Точность: "+accuracy+" · ACPL*: "+acpl+" · проверено "+mine.length+" / "+total;
  $("live-elo").textContent=elo===null?'Недостаточно данных':"≈ "+elo+(mine.length<20||mine.length<total?' · предварительно':'');
  $("my-side").textContent = $("play-mode").value === "free" ? "Свободная доска · ваши "+(flipped?"чёрные":"белые")+" (снизу)" : "Вы играете за " + (flipped ? "чёрных" : "белых");
  for (const block of document.querySelectorAll(".report-side[data-color]")) block.firstChild.textContent = sideLabel(block.dataset.color);
  const key=JSON.stringify([flipped,editing,last?.to,game.fen(),records]);
  if(key===statsKey) return; statsKey=key;
  const box = $('stats'); box.replaceChildren();
  for (const label of ['Класс',sideLabel(mySide()),sideLabel(flipped?'w':'b')]) { const el=document.createElement('strong'); el.textContent=label; box.append(el); }
  for (const k of categories) {
    const label=document.createElement('span'); label.append(badge(k),document.createTextNode(' '+k)); box.append(label);
    for(const c of [mySide(),flipped?'w':'b']) { const n=document.createElement('span'); n.textContent=records.filter(r=>r.color===c&&r.category===k).length; box.append(n); }
  }
  for(const cell of cells) cell.querySelector('.board-badge')?.remove();
  const r=records.find(r=>r.ply===game.history().length && r.fen===game.fen());
  if(!editing && last && r) { const cell=cells.find(c=>c.dataset.square===last.to); const el=badge(r.category); el.classList.add('board-badge'); cell?.append(el); }
}
function tap(s) {
  if(ownPreview)return;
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

function promote(moves) {
  const dialog = $('promotion');
  const choices = $('promotion-choices');
  choices.replaceChildren();
  for (const move of moves) {
    const button = document.createElement('button');
    const img = document.createElement('img');
    img.src = './assets/' + move.color + move.promotion + '.svg';
    img.alt = names[move.promotion];
    button.type = 'button';
    button.append(img);
    button.onclick = () => {
      dialog.close();
      unlockSound();
      play(move);
    };
    choices.append(button);
  }
  dialog.showModal();
}

function play(choice) {
  let before = game.fen();
  last = game.move(choice);
  trail.push(last);
  selected = null;
  sound(
    game.isCheckmate()
      ? 'mate'
      : game.isCheck()
        ? 'check'
        : last.captured
          ? 'capture'
          : 'move',
  );
  if (last.captured && game.isCheck()) sound('capture');
  changed(last);
  scheduleReview();
}
const reportEngine = new Engine();
const persistentKey='chess-evaluations-v3-sf18';
const moveCache = new Map();
try {const saved=JSON.parse(localStorage.getItem(persistentKey)||'[]');for(const [k,v] of saved.slice(-1500))if(typeof k==='string'&&v&&typeof v.category==='string')moveCache.set(k,v);}catch(e){}
let cacheTimer;
function flushCache(){try{localStorage.setItem(persistentKey,JSON.stringify([...moveCache]));}catch(e){}}
addEventListener('pagehide',flushCache);
let arrowColors={};
const cacheKey = (fen,depth,u) => `${fen}|${depth}|${u}`;
function remember(k,v){if(!$('use-cache').checked)return;moveCache.delete(k);moveCache.set(k,v);if(moveCache.size>1500)moveCache.delete(moveCache.keys().next().value);clearTimeout(cacheTimer);cacheTimer=setTimeout(flushCache,500);}
function cached(fen,depth,u){
  if(!$('use-cache').checked)return;
  for(let d=depth;d<=30;d++){const v=moveCache.get(cacheKey(fen,d,u));if(v)return v;}
  // Short searches may end before the target. Actual depth remains explicit.
  for(let d=depth-1;d>=8;d--){const v=moveCache.get(cacheKey(fen,d,u));if(v)return v;}
}
const sacrificeCache=new Map();
function classifyLine(fen,lines,p){
  const best=lines[0];if(!best||!p)return null;
  const key=fen+'|'+p.pv[0];if(!sacrificeCache.has(key)){sacrificeCache.set(key,offered(new Chess(fen),p.pv[0]));if(sacrificeCache.size>512)sacrificeCache.delete(sacrificeCache.keys().next().value);}
  let category=classify(best,p,sacrificeCache.get(key));
  if(category==='Best'&&lines[1]&&lines[1].depth===best.depth&&ep(best)-ep(lines[1])>=.15&&best.depth>=18)category='Great';
  return category;
}
function scored(fen,u,lines,p,depth){
  const b=new Chess(fen),best=lines[0],category=classifyLine(fen,lines,p),actualDepth=Math.min(best.depth,p.depth);
  const v={category,...metrics(best,p,lines,b.moves().length),rawCp:best.mate===null&&p.mate===null?Math.max(0,best.cp-p.cp):null,top:best.pv[0]===u,eval:p.cp,depth:actualDepth};
  remember(cacheKey(fen,actualDepth,u),v);return v;
}

const previewEngine=new Engine();
const analysis = new Engine(),
  reviewer = new Engine(), tacticEngine = new Engine();
const engines=[analysis,reviewer,previewEngine,reportEngine,tacticEngine];
function configureEngines(){for(const engine of engines)engine.setHash(hashSize());}
const uci = (m) => m.from + m.to + (m.promotion || '');
const moveU = (b, u) =>
  b.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
function changed(move) {
  closeOwnPreview();
  reportGen++; reportEngine.cancel(); invalidateBranch(); branchBusy=false; $('game-report').textContent = ''; $('report-button').disabled=false;
  generation++; maiaChoices=[]; $('maia-play').hidden=true; $('maia-info').textContent='';
  analysis.cancel(); tacticEngine.cancel();
  arrows = []; arrowColors={}; clearTactics();
  $('review').textContent = '';
  $('fill').style.width = '50%';
  $('status').textContent = game.isGameOver() ? 'Партия завершена' : 'Готово';
  if(move){const v=cached(move.before,numberSetting('depth'),uci(move));if(v){const ply=trail.length;records=records.filter(r=>r.ply!==ply);records.push({color:move.color,...v,fen:move.after,ply});$('review').textContent=move.san+' — '+v.category;}}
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

function humanScore(b, u, style) {
  let c = b.turn(),
    m = moveU(b, u),
    center = ['d4', 'e4', 'd5', 'e5'];
  let v = center.reduce((n, s) => n + b.attackers(s, c).length, 0) * 3;
  let attack = (b.isCheck() ? 8 : 0) + (m.captured ? 3 : 0);
  return style === 'Aggressive'
    ? v * 0.3 + attack * 1.6
    : style === 'Positional'
      ? v * 1.3 + attack * 0.15
      : v * 0.7 + attack * 0.5;
}
let maiaModel, maiaLoad, maiaChoices=[], maiaFen='', loadedThreads=0;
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
  if(ownPreview){closeOwnPreview();render();return;}
  if(editing)return;
  invalidateBranch();branchBusy=false;
  const i=$('play-mode').value==='free' ? trail.length-1 : trail.findLastIndex(m=>m.color===mySide());
  if(i<0){$('own-review-info').textContent='Сначала сделайте свой ход.';return;}
  const m=trail[i], g=++ownRequest, elo=+$('elo').value;
  $('own-review-info').textContent='Maia анализирует сыгранный ход…';
  try{
    const b=new Chess(m.before), legal=new Set(b.moves({verbose:true}).map(uci));
    const result=await predictMaia(m.before,elo,trail.slice(Math.max(0,i-8),i).map(x=>x.before));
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
    ownPreview={board:b,move:m,arrows:top.map(([u])=>u),colors};
    const rec=records.find(r=>r.ply===i+1&&r.fen===m.after);
    $('own-review-info').textContent='Сыгранный ход '+m.san+': '+(p==null?'нет вероятности':(100*p).toFixed(1)+'%')+' · Maia Elo '+elo+' · Stockfish: '+(rec?.category||'оценка ожидается')+' · '+top.map(([u,p])=>u+' '+(100*p).toFixed(1)+'%').join(' · ');
    $('own-review').textContent='Вернуться к партии';render();
  }catch(e){if(g===ownRequest)$('own-review-info').textContent='Ошибка анализа Maia: '+e.message;}
};
$('maia-play').onclick=()=>{if($('play-mode').value==='opponent' && $('style').value==='Human' && !editing && game.turn()!==mySide() && maiaFen===game.fen() && maiaChoices.length){const u=maiaChoices[0][0];play({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});}};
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
  $('cache-count').textContent='Кеш: '+moveCache.size+'/1500';
}
function clearProgress(){progressRows={};for(const id of ['sf-progress','maia-progress','class-progress','arrow-progress']){$(id+'-row').hidden=true;$(id+'-bar').style.width='0%';}paintProgress();}
function startProgress(id,total=0,steps=0){$(id+'-row').hidden=false;progressRows[id]={start:performance.now(),total,steps,count:0};paintProgress();}
function finishProgress(id,note=''){const v=progressRows[id];if(v){v.end=performance.now();v.done=true;v.note=note;paintProgress();}}
function failProgress(){for(const v of Object.values(progressRows))if(!v.end){v.end=performance.now();v.error=true;}paintProgress();}
function queueAuto(){clearTimeout(autoTimer);autoTimerPending=false;if($('auto').checked&&!editing&&!game.isGameOver()){autoTimerPending=true;autoTimer=setTimeout(()=>{autoTimerPending=false;if($('auto').checked&&!editing&&!game.isGameOver())analyse();},100);}}
setInterval(()=>{if(activeAnalysis||branchBusy)paintProgress();},100);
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
  if(line.depth<5)return line===lines[0]?'Best':null;
  return classifyLine(fen,lines,line);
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
  if(activeAnalysis||!$('tactical-view').checked||editing||ownPreview||$('report-button').disabled)return;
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
  if($('report-button').disabled)return;
  clearTimeout(autoTimer);autoTimerPending=false;
  analysis.cancel();invalidateBranch();branchBusy=false;
  if(reviewBusy){reviewGen++;reviewer.cancel();}
  const g=++generation;
  clearProgress();clearTactics();
  if(editing||game.isGameOver()){activeAnalysis=0;arrows=[];arrowColors={};drawArrows();return;}
  activeAnalysis=g;configureEngines();
  arrows=[];arrowColors={};maiaChoices=[];$('maia-play').hidden=true;$('maia-info').textContent='';drawArrows();
  const fen=game.fen(),style=$('style').value,count=+$(game.turn()==='w'?'wa':'ba').value,depth=numberSetting('depth'),ms=budget();
  const legal=game.moves({verbose:true}),multipv=Math.min(legal.length,style==='Human'||style==='Engine'?Math.max(gradesEnabled()?2:1,count):Math.min(10,legal.length));
  const key=[fen,depth,ms,multipv].join('|');
  let baseline=[],maiaReady=false,mainDone=false;
  const valid=()=>g===generation&&game.fen()===fen&&!editing;
  let maiaTask=Promise.resolve();
  $('status').textContent='Анализ…';
  if(style==='Human'&&($('play-mode').value!=='opponent'||game.turn()!==mySide())){
    startProgress('maia-progress');$('maia-info').textContent='Maia 3 анализирует…';
    maiaTask=predictMaia(fen,+$('elo').value,trail.slice(-8).map(m=>m.before),valid).then(result=>{
      if(!valid())return;
      const set=new Set(legal.map(uci));
      maiaChoices=[...result.moves].filter(([u])=>set.has(u)).sort((a,b)=>b[1]-a[1]).slice(0,count);maiaFen=fen;maiaReady=maiaChoices.length>0;
      $('maia-info').textContent=maiaChoices.map(([u,p])=>u+' '+(100*p).toFixed(1)+'%').join(' · ');
      $('maia-play').hidden=$('play-mode').value!=='opponent'||!maiaReady;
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
    // Keep the original alternative styles only for final ranking.
    if(style!=='Engine'&&style!=='Human'&&r[0].mate===null){
      const top=r[0],near=r.filter(x=>x.mate===null&&top.cp-x.cp<=18);
      near.sort((a,b)=>humanScore(new Chess(fen),b.pv[0],style)+b.cp-humanScore(new Chess(fen),a.pv[0],style)-a.cp);
      r=[...near,...r.filter(x=>!near.includes(x))];
    }
    publishLines(fen,r,maiaReady,maiaReady?'Maia · варианты':style==='Human'?'Stockfish · варианты':'Stockfish · варианты',baseline);
    publishStats(baseline[0],baseline[0]);
    await maiaTask;
    if(!valid())return;
    if(maiaReady&&(gradesEnabled()||$('tactical-view').checked)){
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
        if($('parallel-checks').checked&&(navigator.hardwareConcurrency||1)>=4){for(let i=0;i<missing.length;i+=2)await Promise.all(missing.slice(i,i+2).map((x,j)=>check(x,j?tacticEngine:analysis)));}
        else for(const x of missing)await check(x,analysis);
        if(valid())finishProgress('class-progress');
      }
    }
    if(!valid())return;
    startProgress('arrow-progress');renderTacticPanel();drawArrows();finishProgress('arrow-progress');
  }catch(e){if(valid()){failProgress();$('status').textContent='Ошибка анализа: '+e.message;}}
  finally{if(activeAnalysis===g){activeAnalysis=0;if(baseline.length&&valid())publishStats(baseline[0],baseline[0]);if(valid())classifyBranch();scheduleReview();}}
}

function offered(b, u) {
  let c = b.turn(),
    p = b.get(u.slice(0, 2));
  if (!p || 'pk'.includes(p.type)) return false;
  let initial = material(b, c),
    dest = u.slice(2, 4);
  moveU(b, u);
  return b
    .moves({ verbose: true })
    .filter((m) => m.to === dest && m.captured)
    .some((m) => {
      let t = new Chess(b.fen());
      t.move(m);
      if (initial - material(t, c) < 2) return false;
      return !t
        .moves({ verbose: true })
        .filter((x) => x.to === dest && x.captured)
        .some((x) => {
          let z = new Chess(t.fen());
          z.move(x);
          return initial - material(z, c) < 1.8;
        });
    });
}
const ep = (x) => 1 / (1 + Math.exp(-x.cp / 350));
function classify(best, played, sac) {
  let loss = Math.max(0, ep(best) - ep(played));
  if (
    sac &&
    loss <= 0.02 &&
    (played.mate > 0 || (played.depth >= 18 && ep(played) >= 0.48))
  )
    return 'Brilliant';
  if (best.pv[0] === played.pv[0]) return 'Best';
  if (ep(best) >= 0.75 && ep(played) < 0.6 && loss >= 0.15) return 'Miss';
  return loss < 0.02
    ? 'Excellent'
    : loss < 0.05
      ? 'Good'
      : loss < 0.1
        ? 'Inaccuracy'
        : loss < 0.2
          ? 'Mistake'
          : 'Blunder';
}
let reviewBusy=false, reviewTimer, reviewFailed=new Set();
function scheduleReview(){
  clearTimeout(reviewTimer);
  if(gradesEnabled())reviewTimer=setTimeout(drainReview,180);
}
async function drainReview(){
  if(!gradesEnabled()||reviewBusy||branchBusy||editing||$('report-button').disabled) return;
  const i=trail.findLastIndex((m,i)=>!records.some(r=>r.ply===i+1&&r.fen===m.after&&Number.isFinite(r.quality))&&!reviewFailed.has(m.before+uci(m)));
  if(i<0)return;
  const m=trail[i], fen=m.before, u=uci(m), g=reviewGen;
  if((activeAnalysis||autoTimerPending)&&!cached(fen,numberSetting('depth'),u)){scheduleReview();return;}
  reviewBusy=true;
  $('review').textContent='Проверка хода '+(i+1)+' / '+trail.length+'…';
  try{
    const b=new Chess(fen), depth=numberSetting('depth');
    let v=cached(fen,depth,u);
    if(!v){const r=await reviewer.search(fen,Math.min(3,b.moves().length),1200,depth);if(!r.length)throw Error('Нет оценки');for(const p of r)scored(fen,p.pv[0],r,p,depth);v=cached(fen,depth,u);if(!v){const line=r.find(x=>x.pv[0]===u);if(line)v=scored(fen,u,r,line,depth);}if(!v){const p=(await reviewer.search(fen,1,1200,depth,u))[0];if(!p)throw Error('Нет оценки хода');v=scored(fen,u,r,p,depth);}}
    if(g!==reviewGen||trail[i]!==m)return;
    records=records.filter(r=>r.ply!==i+1);
    records.push({color:m.color,...v,fen:m.after,ply:i+1});
    $('review').textContent=m.san+' — '+v.category;
    save();renderStats();
  }catch(e){if(g===reviewGen&&trail[i]===m){reviewFailed.add(fen+u);$('review').textContent='Не удалось оценить '+m.san+'; доступен полный анализ.';}}
  finally{reviewBusy=false;scheduleReview();}
}
$('report-button').onclick = async () => {
  const history = game.history({verbose:true}), moves = $('report-scope').value==='last' ? history.slice(-1) : history, g=++reportGen, out=$('game-report');
  if(editing || !moves.length) { out.textContent='Сначала сыграй хотя бы один ход.'; return; }
  $('report-button').disabled=true;activeAnalysis=0;clearProgress(); reviewer.cancel(); reviewGen++; analysis.cancel(); invalidateBranch();branchBusy=false; generation++;
  const totals={w:[],b:[]}, updated=[], evaluation=[];
  try {
    for(let i=0;i<moves.length;i++) {
      if(g!==reportGen) return;
      const m=moves[i], b=new Chess(m.before), u=uci(m);
      out.textContent=`Анализ ${i+1} / ${moves.length}…`;
      const depth=numberSetting('depth');
      let v=cached(m.before,depth,u);
      if(!v){
        const lines=await reportEngine.search(m.before,Math.min(3,b.moves().length),1200,depth);
        if(g!==reportGen)return;if(!lines.length)throw Error('Нет оценки');
        for(const line of lines)scored(m.before,line.pv[0],lines,line,depth);
        v=cached(m.before,depth,u);
        if(!v){const p=lines.find(x=>x.pv[0]===u);if(p)v=scored(m.before,u,lines,p,depth);}
        if(!v){const played=(await reportEngine.search(m.before,1,1200,depth,u))[0];if(g!==reportGen)return;if(!played)throw Error('Нет оценки хода');v=scored(m.before,u,lines,played,depth);}
      }
      totals[m.color].push({loss:v.loss,cp:v.rawCp,top:v.top,near:v.loss<=.05});
      evaluation.push(Math.max(-1000,Math.min(1000,v.eval*(m.color==='w'?1:-1))));
      updated.push({color:m.color,...v,fen:m.after,ply:history.length-moves.length+i+1});
    }
    records= moves.length===history.length ? updated : [...records.filter(r=>r.ply!==history.length),...updated]; save(); renderStats(); out.replaceChildren();
    for(const c of [mySide(),flipped?'w':'b']) {
      const a=totals[c]; if(!a.length) continue;
      const mean=k=>a.reduce((sum,x)=>sum+Number(x[k]),0)/a.length;
      const cp=a.filter(x=>x.cp!==null); const acpl=cp.length?(cp.reduce((sum,x)=>sum+x.cp,0)/cp.length).toFixed(1):'—';
      const block=document.createElement('div'); block.className='report-side';
      block.dataset.color=c; block.append(document.createTextNode(sideLabel(c))); block.append(document.createTextNode(` · ${a.length} ходов\nТочность (оценка): ${(100*(1-mean('loss'))).toFixed(1)}%\nСовпадение с первым ходом движка: ${(100*mean('top')).toFixed(0)}%\nБлизкие к лучшему: ${(100*mean('near')).toFixed(0)}%\nACPL (без матовых оценок): ${acpl} cp\nСредняя потеря ожидаемого результата: ${(100*mean('loss')).toFixed(1)} п.п.`)); out.append(block);
    }
    const chart=document.createElement('div'); chart.innerHTML='<strong>График оценки · белые выше линии</strong><svg viewBox="0 0 320 120" style="width:100%;height:auto;position:static" role="img" aria-label="График оценки"><path d="M0 60 H320" stroke="#888"/><polyline fill="none" stroke="#81b64c" stroke-width="2" points="'+evaluation.map((v,i)=>`${(i+1)*320/evaluation.length},${60-v*.055}`).join(' ')+'"/></svg>'; out.append(chart);
    const note=document.createElement('small'); note.textContent='Реалистичность: по этим показателям нельзя определить, человек ли играл. Для вероятностей человеческих ходов нужна модель наподобие Maia. Точность — собственная приближённая метрика, не Chess.com.'; out.append(note);
  } catch(e) { if(g===reportGen) out.textContent='Анализ не завершён: '+e.message; }
  finally { if(g===reportGen) { $('report-button').disabled=false; queueAuto();scheduleReview(); } }
};
$('undo').onclick = () => {
  let fen = game.fen();
  if (game.undo()) {
    trail.pop();
    records = records.filter((r) => r.ply ? r.ply <= game.history().length : r.fen !== fen);
    last = game.history({ verbose: true }).at(-1) || null;
    changed();
  }
};
$('flip').onclick = () => {
  closeOwnPreview();
  activeAnimations.forEach((animation) => animation.cancel());
  flipped = !flipped;
  render();
  renderTacticPanel();drawArrows();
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
$('play-mode').onchange=()=>{closeOwnPreview();generation++;analysis.cancel();arrows=[];arrowColors={};maiaChoices=[];$('maia-play').hidden=true;selected=null;render();analyse();};
for (const id of ['style', 'elo', 'depth', 'wa', 'ba'])
  $(id).onchange = analyse;
$('quality-preset').onchange=()=>{$('depth').value=$('quality-preset').value;analyse();};
$('auto').onchange = () => {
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
  closeOwnPreview();
  reportGen++; reportEngine.cancel(); $('report-button').disabled=false; $('game-report').textContent='';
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
    $('status').textContent = game.isGameOver() ? 'Партия завершена' : 'Готово';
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
$('quick-clear').onclick=()=>{if(!editing)$('edit').onclick();$('clear').onclick();};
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
$('view-both').onclick=()=>{arrowSide='both';renderTacticPanel();drawArrows();};
$('view-own').onclick=()=>{arrowSide='own';renderTacticPanel();drawArrows();};
$('view-opponent').onclick=()=>{arrowSide='opponent';renderTacticPanel();drawArrows();};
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
  savePreferences();if(id==='keep-screen'){void ensureScreenLock();return;}configureEngines();
  $('thread-info').textContent='Stockfish: 1 поток на движок · Maia: '+maiaThreads()+' поток(а)'+(globalThis.crossOriginIsolated===true?'':' · браузер без изоляции');
  if(id==='show-eval'||id==='show-nps'){applyVisibility();return;}
  if(id==='pv-length'||id==='tactical-view'){if(!$('tactical-view').checked)arrowSide='both';renderTacticPanel();drawArrows();if(!activeAnalysis){invalidateBranch();branchBusy=false;classifyBranch();}return;}
  if(id==='classify-live'&&!gradesEnabled()){reviewGen++;reviewer.cancel();tacticGrades.clear();arrowColors={};renderTacticPanel();drawArrows();}
  if(id==='use-cache'&&!$('use-cache').checked){positionCache.clear();maiaPredictions.clear();}
  if($('auto').checked||activeAnalysis)analyse();else{renderTacticPanel();drawArrows();}
};
configureEngines();applyVisibility();
void ensureScreenLock();
render();
$('status').textContent = 'Готово';
queueAuto();scheduleReview();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker
    .register('./sw.js', { updateViaCache: 'none' })
    .catch(() => {});
}


