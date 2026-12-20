// Local chess result detection: actual terminal positions, not engine estimates.
export function gameResult(board){
 if(board.isCheckmate())return {winner:board.turn()==='w'?'b':'w',reason:'Мат',kind:'mate'};
 if(board.isStalemate())return {winner:null,reason:'Пат',kind:'draw'};
 if(board.isInsufficientMaterial())return {winner:null,reason:'Недостаточно материала',kind:'draw'};
 if(board.isThreefoldRepetition())return {winner:null,reason:'Троекратное повторение',kind:'draw'};
 if(board.isDrawByFiftyMoves())return {winner:null,reason:'Правило 50 ходов',kind:'draw'};
 return null;
}
export function outcomeFor(result,color){return !result?'':result.winner===null?'draw':result.winner===color?'win':'loss';}
export function resultLabel(result,mode,mySide){
 if(!result)return '';
 if(!result.winner)return 'Ничья · '+result.reason;
 const color=result.winner==='w'?'Белые':'Чёрные';
 return (mode==='opponent'?(result.winner===mySide?'Вы выиграли':'Вы проиграли'):color+' победили')+' · '+result.reason;
}
