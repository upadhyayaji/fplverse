import assert from "node:assert/strict";
import {minutesFor,availability} from "../assets/prediction-minutes.mjs";
import {predictPlayerBreakdown as predict} from "../assets/predictions.mjs";
import {predictPlayerPoints as v3} from "../assets/predictions-v3.mjs";
import {attachHistory} from "../assets/prediction-history.mjs";
import {recentMatches} from "../assets/prediction-recent.mjs";
import {makeSnapshot} from "../scripts/prediction-audit.mjs";

const fixtures=Array.from({length:6},(_,i)=>({id:i+1,event:i+1,team_h:1,team_a:2,
  finished:true,team_h_score:1,team_a_score:1,kickoff_time:`2026-09-${String(i+1).padStart(2,"0")}T12:00:00Z`}))
  .concat({id:7,event:7,team_h:1,team_a:2,team_h_difficulty:3,team_a_difficulty:3});
const player=(id,position,starts)=>({id,code:id,team:1,element_type:position,web_name:`P${id}`,
  starts,minutes:starts*80,status:"a",chance_of_playing_next_round:null,
  expected_goals:1,expected_assists:.5,defensive_contribution:starts*7});
const roster=()=>[player(1,1,6),player(2,1,0),player(3,1,0),
  ...Array.from({length:24},(_,i)=>player(i+4,2+i%3,i<10?6:1))];
const run=players=>players.map(p=>({p,states:minutesFor({player:p,players,fixtures,gameweek:7,completedGameweeks:6})}));
const mean=states=>states.reduce((s,r)=>s+r.probability*r.minutes,0);
const starts=states=>states[0].probability+states[1].probability;
function check(players) {
  const rows=run(players);
  for(const {p,states} of rows) {
    assert(mean(states)>=0 && mean(states)<=90+1e-8);
    assert(states.reduce((s,r)=>s+r.probability,0)<=availability(p)+1e-8);
  }
  for(const [keeper,budget] of [[true,90],[false,900]]) {
    assert(rows.filter(r=>(r.p.element_type===1)===keeper).reduce((s,r)=>s+mean(r.states),0)<=budget+1e-8);
  }
  return rows;
}
const healthy=check(roster());
assert(Math.abs(healthy.filter(r=>r.p.element_type===1).reduce((s,r)=>s+starts(r.states),0)-1)<1e-8);
assert(Math.abs(healthy.filter(r=>r.p.element_type!==1).reduce((s,r)=>s+starts(r.states),0)-10)<1e-8);
assert(starts(healthy[0].states)>.95,"regular goalkeeper should dominate unused backups");
const injured=roster();injured[0].chance_of_playing_next_round=0;
assert.equal(mean(check(injured)[0].states),0);
assert(starts(run(injured)[1].states)>starts(healthy[1].states),"backup receives available keeper slot");
check(roster().map(p=>({...p,chance_of_playing_next_round:25})));
assert(check(roster().map(p=>({...p,chance_of_playing_next_round:0}))).every(r=>mean(r.states)===0));
const partial=roster().slice(0,4);check(partial);
const reversed=check(roster().reverse());
for(const r of healthy)assert(Math.abs(mean(r.states)-mean(reversed.find(x=>x.p.id===r.p.id).states))<1e-8);

const log=(recentStarts)=>({capturedAt:"2026-09-07T00:00:00Z",matches:fixtures.filter(f=>f.finished).map(f=>({fixture:f.id,round:f.event,kickoff_time:f.kickoff_time,starts:recentStarts,minutes:recentStarts*90,defensive_contribution:recentStarts*13}))});
const promoted=roster();promoted[14].prediction_recent=log(1);
assert(starts(run(promoted)[14].states)>starts(healthy[14].states),"recent starts raise a new starter's share");
const benched=roster();benched[3].prediction_recent=log(0);
assert(starts(run(benched)[3].states)<starts(healthy[3].states),"recent benching reduces former starter's share");
const dc=player(100,2,6);dc.defensive_contribution=36;
const before=predict({player:dc,fixtures,gameweek:7,completedGameweeks:6});
const after=predict({player:{...dc,prediction_recent:log(1)},fixtures,gameweek:7,completedGameweeks:6});
assert(after.components.defensiveContributions>before.components.defensiveContributions);
assert(after.components.defensiveContributions<=2);
assert.deepEqual(recentMatches({...dc,prediction_recent:log(1)},fixtures,3).map(r=>r.fixture),[2,1]);
const duplicate=log(1);duplicate.matches.push(duplicate.matches[0]);
assert.equal(recentMatches({...dc,prediction_recent:duplicate},fixtures,7).length,6);

const capturedAt="2026-09-07T00:00:00Z",now=Date.parse(capturedAt)+3600000;
const bootstrap=()=>({events:[{deadline_time:"2026-08-01T10:00:00Z"}],elements:[{...dc,code:100}]});
const archive={schema:1,season:2026,capturedAt,players:{100:{code:100,seasons:[],recent:log(1).matches}}};
const b=bootstrap();assert(attachHistory(b,archive,now));assert.equal(b.elements[0].prediction_recent.matches.length,6);
const stale=bootstrap();assert(attachHistory(stale,archive,now+73*3600000));assert.equal(stale.elements[0].prediction_recent,undefined);
assert(!attachHistory(bootstrap(),archive,now-2*3600000),"future captures are rejected");
assert(!attachHistory(bootstrap(),{...archive,season:2025},now));

// New snapshots use all club players and keep v3's exact simultaneous forecast.
const players=roster();
const snapshot=makeSnapshot({events:[{id:1,deadline_time:"2026-08-01T10:00:00Z",finished:true},
  {id:7,deadline_time:"2026-09-08T10:00:00Z",finished:false}],elements:players},fixtures,"2026-09-07T12:00:00Z","test");
for(const frozen of snapshot.players) {
  const p=players.find(p=>p.id===frozen.id);
  const opts={player:p,players,fixtures,gameweek:7,completedGameweeks:1};
  assert.equal(frozen.predicted,predict(opts).total);
  assert.equal(frozen.previousModel,v3(opts));
}
console.log("Team minutes: budgets, availability, reserve keepers, roster order, recent roles, DC, cutoff and frozen model parity passed.");
