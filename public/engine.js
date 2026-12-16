const N=6,SB=5,BB=10,BUYIN=500,TURN=30;
const RANKS='23456789TJQKA',SUITS='shdc';
const HN=['Højt kort','Et par','To par','Tre ens','Straight','Flush','Fuldt hus','Fire ens','Straight flush'];
const STREET={preflop:'flop',flop:'turn',turn:'river',river:'showdown'};
const clone=o=>JSON.parse(JSON.stringify(o));
function newState(host){return{v:0,host,hand:0,phase:'idle',button:-1,board:[],seats:Array(N).fill(null),toAct:-1,curBet:0,minRaise:BB,need:null,shown:{},hn:{},results:null,log:[],sbI:-1,bbI:-1}}
const inH=s=>!!(s&&s.inHand&&!s.folded);
const canAct=s=>inH(s)&&!s.allin;
function nextIdx(S,from,p){for(let k=1;k<=N;k++){const i=((from+k)%N+N)%N;if(p(S.seats[i],i))return i}return -1}
function addLog(S,e){S.log=[...(S.log||[]).slice(-11),e]}
function post(S,i,a){const s=S.seats[i];a=Math.max(0,Math.min(a,s.stack));s.stack-=a;s.bet+=a;s.tot+=a;if(s.stack===0)s.allin=true;return a}
const potOf=S=>S.seats.reduce((t,s)=>t+(s?s.tot:0),0);

function startHand(S){
  for(const s of S.seats)if(s){s.inHand=s.stack>0&&!s.idle;Object.assign(s,{folded:false,allin:false,bet:0,tot:0,acted:false,enc:null})}
  const n=S.seats.filter(s=>s&&s.inHand).length;
  if(n<2){S.phase='idle';S.toAct=-1;S.need=null;return false}
  S.hand++;S.board=[];S.shown={};S.hn={};S.results=null;S.need=null;
  S.button=nextIdx(S,S.button<0?N-1:S.button,s=>s&&s.inHand);
  const sb=n===2?S.button:nextIdx(S,S.button,s=>s&&s.inHand),bb=nextIdx(S,sb,s=>s&&s.inHand);
  S.sbI=sb;S.bbI=bb;
  post(S,sb,SB);post(S,bb,BB);
  S.curBet=BB;S.minRaise=BB;S.phase='preflop';
  addLog(S,{t:`Hånd #${S.hand} begynder · blinds ${SB}/${BB} kr`});
  advance(S,bb);
  return true;
}

function advance(S,from){
  const live=S.seats.filter(inH);
  if(live.length<=1){S.toAct=-1;S.need='fold';return}
  const acts=S.seats.filter(canAct);
  const pend=s=>canAct(s)&&(!s.acted||s.bet<S.curBet);
  if(!S.seats.some(pend)||(acts.length===1&&acts[0].bet>=S.curBet)){S.toAct=-1;S.need=STREET[S.phase];return}
  S.toAct=nextIdx(S,from,pend);
}

function act(S,i,type,amt){
  if(S.toAct!==i||S.need)return 'Det er ikke din tur';
  const s=S.seats[i],call=S.curBet-s.bet,id=s.id;
  if(type==='fold'){s.folded=true;addLog(S,{id,t:'folder'})}
  else if(type==='check'){if(call>0)return 'Du kan ikke checke – der er en indsats';addLog(S,{id,t:'checker'})}
  else if(type==='call'){if(call<=0)return 'Intet at calle';const a=post(S,i,call);addLog(S,{id,t:`caller ${a} kr${s.allin?' (all-in)':''}`})}
  else if(type==='raise'){
    const max=s.bet+s.stack;let to=Math.min(Math.round(Number(amt)||0),max);
    if(to<=S.curBet)return `Du skal mindst hæve til ${Math.min(S.curBet+S.minRaise,max)} kr`;
    if(to<S.curBet+S.minRaise&&to<max)return `Du skal mindst hæve til ${S.curBet+S.minRaise} kr`;
    const prev=S.curBet;post(S,i,to-s.bet);
    if(s.bet-prev>=S.minRaise){S.minRaise=s.bet-prev;for(const o of S.seats)if(o&&o!==s)o.acted=false}
    S.curBet=s.bet;
    addLog(S,{id,t:`${prev===0?'byder':'hæver til'} ${s.bet} kr${s.allin?' (all-in)':''}`});
  } else return 'Ukendt handling';
  s.acted=true;
  advance(S,i);
  return null;
}

function rnd(n){const a=new Uint32Array(1);crypto.getRandomValues(a);return a[0]%n}
function deal(S){
  const d=[];for(const r of RANKS)for(const u of SUITS)d.push(r+u);
  for(let i=d.length-1;i>0;i--){const j=rnd(i+1);[d[i],d[j]]=[d[j],d[i]]}
  const order=[];for(let k=1;k<=N;k++){const i=(S.button+k)%N;if(S.seats[i]&&S.seats[i].inHand)order.push(i)}
  const holes={};let p=0;
  order.forEach(i=>holes[i]=[d[p++]]);order.forEach(i=>holes[i].push(d[p++]));
  return{hand:S.hand,holes,board:d.slice(p,p+5)};
}

function reveal(S,pv){
  const need=S.need;S.need=null;
  if(need==='fold'){
    const w=S.seats.findIndex(inH),pot=potOf(S);
    S.seats[w].stack+=pot;
    for(const s of S.seats)if(s){s.bet=0;s.tot=0}
    S.results=[{i:w,won:pot,hn:''}];S.phase='showdown';S.toAct=-1;
    addLog(S,{id:S.seats[w].id,t:`vinder ${pot} kr`});return;
  }
  if(need==='showdown'){showdown(S,pv);return}
  S.board=pv.board.slice(0,{flop:3,turn:4,river:5}[need]);
  S.phase=need;
  for(const s of S.seats)if(s){s.bet=0;s.acted=false}
  S.curBet=0;S.minRaise=BB;
  addLog(S,{t:{flop:'Flop',turn:'Turn',river:'River'}[need]+': '+S.board.join(' ')});
  advance(S,S.button);
}

function showdown(S,pv){
  S.phase='showdown';S.toAct=-1;S.board=pv.board.slice(0,5);
  const live=[],sc={};
  S.seats.forEach((s,i)=>{if(inH(s)){live.push(i);S.shown[i]=pv.holes[i];sc[i]=best7([...pv.holes[i],...S.board]);S.hn[i]=HN[sc[i][0]]}});
  const levels=[...new Set(live.map(i=>S.seats[i].tot))].sort((a,b)=>a-b);
  const won={};let prev=0;
  levels.forEach((L,li)=>{
    let amt=0;for(const s of S.seats)if(s)amt+=Math.max(0,Math.min(s.tot,L)-prev);
    if(li===levels.length-1)for(const s of S.seats)if(s&&s.tot>L)amt+=s.tot-L;
    const el=live.filter(i=>S.seats[i].tot>=L);
    let best=null,ws=[];
    for(const i of el){const c=best?cmp(sc[i],best):1;if(c>0){best=sc[i];ws=[i]}else if(c===0)ws.push(i)}
    ws.sort((a,b)=>((a-S.button+N-1)%N)-((b-S.button+N-1)%N));
    const share=Math.floor(amt/ws.length);let rem=amt-share*ws.length;
    for(const i of ws){won[i]=(won[i]||0)+share+(rem>0?1:0);if(rem>0)rem--}
    prev=L;
  });
  S.results=[];
  for(const i in won){S.seats[i].stack+=won[i];S.results.push({i:+i,won:won[i],hn:S.hn[i]});addLog(S,{id:S.seats[i].id,t:`vinder ${won[i]} kr med ${S.hn[i].toLowerCase()}`})}
  for(const s of S.seats)if(s){s.bet=0;s.tot=0}
}

function voidHand(S,why){
  for(const s of S.seats)if(s){s.stack+=s.tot;s.tot=0;s.bet=0;s.inHand=false;s.enc=null}
  Object.assign(S,{phase:'idle',need:null,toAct:-1,board:[],shown:{},hn:{},results:null,curBet:0});
  addLog(S,{t:why});
}

const rv=c=>RANKS.indexOf(c[0])+2;
function score5(c){
  const r=c.map(rv).sort((a,b)=>b-a),fl=c.every(x=>x[1]===c[0][1]);
  const cnt={};r.forEach(v=>cnt[v]=(cnt[v]||0)+1);
  const g=Object.entries(cnt).map(([v,n])=>[+v,n]).sort((a,b)=>b[1]-a[1]||b[0]-a[0]);
  const u=[...new Set(r)];let st=0;
  if(u.length===5){if(u[0]-u[4]===4)st=u[0];else if(u[0]===14&&u[1]===5)st=5}
  if(st&&fl)return[8,st];
  if(g[0][1]===4)return[7,g[0][0],g[1][0]];
  if(g[0][1]===3&&g[1][1]===2)return[6,g[0][0],g[1][0]];
  if(fl)return[5,...r];
  if(st)return[4,st];
  if(g[0][1]===3)return[3,...g.map(x=>x[0])];
  if(g[0][1]===2&&g[1][1]===2)return[2,...g.map(x=>x[0])];
  if(g[0][1]===2)return[1,...g.map(x=>x[0])];
  return[0,...r];
}
function cmp(a,b){for(let k=0;k<Math.max(a.length,b.length);k++){const d=(a[k]||0)-(b[k]||0);if(d)return d}return 0}
function best7(cs){let b=null;for(let a=0;a<cs.length;a++)for(let c=a+1;c<cs.length;c++){const h=cs.filter((_,k)=>k!==a&&k!==c),s=score5(h);if(!b||cmp(s,b)>0)b=s}return b}
if(typeof module!=='undefined')module.exports={N,SB,BB,BUYIN,TURN,HN,newState,startHand,act,deal,reveal,voidHand,clone,addLog,inH,canAct,potOf};
