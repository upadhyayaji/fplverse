import { recentMatches } from "./prediction-recent.mjs";
const clamp = (x,lo,hi) => Math.max(lo,Math.min(hi,x));
const num = (x,d=0) => x == null || x === "" || !Number.isFinite(Number(x)) ? d : Number(x);

export function availability(player) {
  if (player.removed === true || player.can_select === false) return 0;
  return player.chance_of_playing_next_round != null
    ? clamp(num(player.chance_of_playing_next_round)/100,0,1)
    : !player.status || player.status === "a" ? 1 : .55;
}

function profile(player, games, fixtures, gameweek) {
  const starts = Math.max(0,num(player.starts)), minutes = Math.max(0,num(player.minutes));
  const opportunities = Math.max(games,starts,minutes/90);
  const keeper = Number(player.element_type) === 1;
  // Keeper appearances are strongly concentrated; do not give every unused reserve
  // the outfield prior of 1.5 starts. Equal priors still work at the season's start.
  const baseStart = clamp(keeper ? (starts+.1)/(opportunities+.2) : (starts+1.5)/(opportunities+2),0,1);
  let start = baseStart;
  let length = starts ? clamp(minutes/starts,45,90) : 75;
  let long = clamp((length-45)/30,0,1);
  let longMinutes = clamp(length,60,90), shortMinutes = 45;
  let cameo = keeper ? 0 : minutes > 0 ? .35 : .15, cameoMinutes = 15;
  const rows = recentMatches(player,fixtures,gameweek).slice(0,6);
  const weighted = rows.map((row,i) => ({...row,w:Math.pow(.8,i)}));
  if (weighted.length >= 2 && weighted.every(r=>r.starts === 0 || r.starts === 1)) {
    const weight = weighted.reduce((s,r)=>s+r.w,0);
    start = (2*baseStart + weighted.reduce((s,r)=>s+r.w*r.starts,0))/(2+weight);
    const begun = weighted.filter(r=>r.starts===1);
    if (begun.length) {
      const w = begun.reduce((s,r)=>s+r.w,0);
      long = (2*long + begun.reduce((s,r)=>s+r.w*(r.minutes>=60),0))/(2+w);
      const full = begun.filter(r=>r.minutes>=60), short = begun.filter(r=>r.minutes<60);
      if (full.length) longMinutes = (2*longMinutes+full.reduce((s,r)=>s+r.w*r.minutes,0))/(2+full.reduce((s,r)=>s+r.w,0));
      if (short.length) shortMinutes = (2*shortMinutes+short.reduce((s,r)=>s+r.w*r.minutes,0))/(2+short.reduce((s,r)=>s+r.w,0));
    }
    const bench = weighted.filter(r=>r.starts===0);
    if (!keeper && bench.length) {
      const w = bench.reduce((s,r)=>s+r.w,0), played = bench.filter(r=>r.minutes>0);
      cameo = (2*cameo+played.reduce((s,r)=>s+r.w,0))/(2+w);
      if (played.length) cameoMinutes = (2*15+played.reduce((s,r)=>s+r.w*r.minutes,0))/(2+played.reduce((s,r)=>s+r.w,0));
    }
  }
  return {player,available:availability(player),start,long,longMinutes,shortMinutes,cameo,cameoMinutes};
}

// Allocate a fixed number of starting slots, with each probability <= availability.
// Do not impose FPL fantasy formations on a real club's positional classifications.
function allocate(profiles, slots) {
  const result = profiles.map(()=>0);
  let remaining = Math.min(slots,profiles.reduce((s,p)=>s+p.available,0));
  let active = profiles.map((_,i)=>i).filter(i=>profiles[i].available>0);
  while (active.length && remaining>1e-10) {
    const weights = active.map(i=>Math.max(1e-6,profiles[i].start)*profiles[i].available);
    const total = weights.reduce((s,w)=>s+w,0);
    const capped = active.filter((i,j)=>remaining*weights[j]/total >= profiles[i].available);
    if (!capped.length) {
      active.forEach((i,j)=>{result[i]=remaining*weights[j]/total;}); break;
    }
    for (const i of capped) {result[i]=profiles[i].available;remaining-=result[i];}
    active = active.filter(i=>!capped.includes(i));
  }
  return result;
}

function states(p, start, cameoScale=1) {
  return [{probability:start*p.long,minutes:p.longMinutes},
    {probability:start*(1-p.long),minutes:p.shortMinutes},
    {probability:Math.max(0,p.available-start)*p.cameo*cameoScale,minutes:p.cameoMinutes}];
}
const cache = new WeakMap();
export function minutesFor({player,players,fixtures=[],gameweek,completedGameweeks=0}) {
  const gamesFor = team => fixtures.filter(f=>f.finished && f.event<gameweek && (f.team_h===team || f.team_a===team)).length || completedGameweeks;
  if (!Array.isArray(players) || !players.includes(player)) {
    const p=profile(player,gamesFor(player.team),fixtures,gameweek);
    return states(p,p.start*p.available);
  }
  let byFixtures=cache.get(players);
  if (!byFixtures) {byFixtures=new WeakMap();cache.set(players,byFixtures);}
  let weeks=byFixtures.get(fixtures);
  if (!weeks) {weeks=new Map();byFixtures.set(fixtures,weeks);}
  const key=`${gameweek}:${completedGameweeks}`;
  if (!weeks.has(key)) {
    const result=new Map(),clubs=new Map();
    for(const p of players) {
      if(!clubs.has(p.team))clubs.set(p.team,[]);
      clubs.get(p.team).push(profile(p,gamesFor(p.team),fixtures,gameweek));
    }
    for(const club of clubs.values()) {
      const keepers=club.filter(p=>Number(p.player.element_type)===1);
      const outfield=club.filter(p=>[2,3,4].includes(Number(p.player.element_type)));
      // A partial roster (including small test fixtures) must not fabricate certainty.
      const complete=keepers.length>=1 && outfield.length>=10;
      for(const [group,slots,budget] of [[keepers,1,90],[outfield,10,900]]) {
        const start=allocate(group,complete ? slots : Math.min(slots,group.reduce((s,p)=>s+p.start*p.available,0)));
        const startMinutes=group.reduce((s,p,i)=>s+start[i]*(p.long*p.longMinutes+(1-p.long)*p.shortMinutes),0);
        const benchMinutes=group.reduce((s,p,i)=>s+Math.max(0,p.available-start[i])*p.cameo*p.cameoMinutes,0);
        const cameoScale=benchMinutes>0 ? Math.min(1,Math.max(0,budget-startMinutes)/benchMinutes) : 1;
        group.forEach((p,i)=>result.set(p.player,states(p,start[i],cameoScale)));
      }
    }
    weeks.set(key,result);
  }
  return weeks.get(key).get(player) || [];
}
