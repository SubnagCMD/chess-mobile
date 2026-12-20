// Meridian — original scalable chess artwork for Chess Mobile.
// Familiar Staunton-inspired silhouettes, with a distinctive flared plinth and engraved trim.
const shapes={
 p:`<circle cx="40" cy="23" r="11"/><path d="M31 34h18c-1 10 2 20 9 27H22c7-7 10-17 9-27Z"/><path class="engrave" d="M32 43h16"/>`,
 n:`<path d="M22 61c1-12 9-21 18-29l-12 4-8 10-12-6 9-17 13-9 3-8 9 8 7-3c14 7 21 22 17 50Z"/><path class="engrave" d="M45 18c10 7 13 19 12 31M28 27l-7 5M34 15l3 3"/><circle class="eye" cx="31" cy="23" r="2.6"/>`,
 b:`<circle cx="40" cy="9" r="4"/><path d="M40 15c4 6 15 15 15 26 0 7-5 12-8 14l8 6H25l8-6c-3-2-8-7-8-14 0-11 11-20 15-26Z"/><path class="cut" d="m40 24 8 11"/><path class="engrave" d="M30 49h20M33 56h14"/>`,
 r:`<path d="M18 14h10v11h7V14h10v11h7V14h10v20l-7 6 2 21H23l2-21-7-6Z"/><path class="engrave" d="M19 34h42M27 43h26M29 55h22"/>`,
 q:`<path d="m15 24 13 14 4-18 8 15 8-15 4 18 13-14-7 26-2 11H24l-2-11Z"/><circle cx="15" cy="22" r="4.5"/><circle cx="32" cy="18" r="4.5"/><circle cx="48" cy="18" r="4.5"/><circle cx="65" cy="22" r="4.5"/><path class="engrave" d="M23 49h34M26 56h28"/><path class="inlay" d="m40 39 4 6-4 6-4-6Z"/>`,
 k:`<path d="M36 28V15h-8V8h8V2h8v6h8v7h-8v13Z"/><path d="M40 28c-7-11-23-10-25 3-2 9 6 15 11 20l1 10h26l1-10c5-5 13-11 11-20-2-13-18-14-25-3Z"/><path class="engrave" d="M40 29v19M23 35c5 1 9 4 12 8m22-8c-5 1-9 4-12 8M27 51h26"/><path class="inlay" d="m40 47 4 5-4 5-4-5Z"/>`
};
const palette={
 w:{fill:'#fff4dc',shade:'#ddc9a6',edge:'#403b34',detail:'#8e795c',eye:'#403b34',accent:'#bb8a49'},
 b:{fill:'#424c50',shade:'#253035',edge:'#111d21',detail:'#a3b0ae',eye:'#f2ddb7',accent:'#d6ab66'}
};
export function pieceArt(color,type){
 const p=palette[color];if(!p||!shapes[type])return '';
 return `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80">
 <defs><linearGradient id="body" x1="0" y1="0" x2=".35" y2="1"><stop stop-color="${p.fill}"/><stop offset="1" stop-color="${p.shade}"/></linearGradient></defs>
 <style>.engrave{fill:none;stroke:${p.detail};stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.cut{fill:none;stroke:${p.edge};stroke-width:3.5;stroke-linecap:round}.eye{fill:${p.eye};stroke:none}.inlay{fill:${p.accent};stroke:${p.detail};stroke-width:1.1}</style>
 <ellipse cx="40" cy="74" rx="28" ry="3.3" fill="#172324" opacity=".19"/>
 <g fill="url(#body)" stroke="${p.edge}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
 ${shapes[type]}
 <path d="M22 60h36l4 7h-44z"/><path d="M18 67h44l5 6H13Z"/>
 <path class="engrave" d="M24 64h32M20 70h40"/>
 </g></svg>`;
}
const sources={};
for(const color of ['w','b'])for(const type of ['p','n','b','r','q','k'])sources[color+type]='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(pieceArt(color,type));
export const pieceSource=(color,type)=>sources[color+type]||'';
