// Chess Mobile original classic monochrome set (Staunton-inspired).
// Smooth silhouettes with offset, rounded stepped bases and discreet carved lines.
const shapes={
 p:`<path d="M32 34h16c-1 10 2 17 10 25H22c8-8 11-15 10-25Z"/><circle cx="40" cy="23" r="12"/><path class="detail" d="M30 46c7 2 13 2 20 0"/>`,
 n:`<path d="M20 59c2-10 8-17 17-23-4 1-9 0-13 5l-3 5c-3 2-9-3-11-6l12-17 9-7 2-9 9 7c11 1 19 9 23 21 2 7 3 15 1 24Z"/><path class="detail" d="M40 19c12 4 18 15 19 26M31 36c6-2 10-6 12-11M17 37l4 2"/><circle class="eye" cx="29.5" cy="25.5" r="2.3"/>`,
 b:`<circle cx="40" cy="12" r="4.3"/><path d="M40 17c-7 8-17 16-17 25 0 8 7 13 13 15l-10 3h28l-10-3c6-2 13-7 13-15 0-5-3-10-7-15-3-4-7-7-10-10Z"/><path class="cut" d="M41 25l10 11"/><path class="detail" d="M29 48c7 3 15 3 22 0"/>`,
 r:`<path d="M18 15h11v10h6V15h10v10h6V15h11v17c0 3-3 6-7 7l-2 8 4 12H23l4-12-2-8c-4-1-7-4-7-7Z"/><path class="detail" d="M19 32h42M27 41h26M27 53h26"/>`,
 q:`<path d="M14 24l13 13 5-17 8 15 8-15 5 17 13-13-8 24-4 11H26l-4-11Z"/><circle cx="14" cy="21" r="4.2"/><circle cx="32" cy="17" r="4.2"/><circle cx="48" cy="17" r="4.2"/><circle cx="66" cy="21" r="4.2"/><path class="detail" d="M23 47c11 4 23 4 34 0M27 54h26"/>`,
 k:`<path d="M36 25V15h-7V8h7V3h8v5h7v7h-7v10Z"/><path d="M40 27c-5-8-18-11-24-2-6 9 0 18 10 25l2 9h24l2-9c10-7 16-16 10-25-6-9-19-6-24 2Z"/><path class="detail" d="M40 28v19M21 32c4 0 8 4 12 8m26-8c-4 0-8 4-12 8M28 51h24"/>`
};
const palette={
 w:{fill:'#fafaf9',shade:'#dededb',edge:'#454545',detail:'#777775',eye:'#383838'},
 b:{fill:'#414141',shade:'#242424',edge:'#161616',detail:'#929292',eye:'#e9e9e8'}
};
export function pieceArt(color,type){
 const p=palette[color];if(!p||!shapes[type])return '';
 return `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="4 0 72 80">
 <defs><linearGradient id="body" x1="0" y1="0" x2=".25" y2="1"><stop stop-color="${p.fill}"/><stop offset="1" stop-color="${p.shade}"/></linearGradient></defs>
 <style>.detail{fill:none;stroke:${p.detail};stroke-width:1.85;stroke-linecap:round;stroke-linejoin:round}.cut{fill:none;stroke:${p.edge};stroke-width:3.4;stroke-linecap:round}.eye{fill:${p.eye};stroke:none}</style>
 <ellipse cx="40" cy="74" rx="27" ry="2.8" fill="#171717" opacity=".15"/>
 <g fill="url(#body)" stroke="${p.edge}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
 ${shapes[type]}
 <path d="M23 59h34c2 0 4 2 4 4v3H19v-3c0-2 2-4 4-4Z"/>
 <path d="M19 66h42l5 4v3H14v-3Z"/><path class="detail" d="M23 63h34"/>
 </g></svg>`;
}
const sources={};
for(const color of ['w','b'])for(const type of ['p','n','b','r','q','k'])sources[color+type]='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(pieceArt(color,type));
export const pieceSource=(color,type)=>sources[color+type]||'';
