// Retrospective diagnostic only. These gameweeks have already informed the design.
// Never enrich old inputs with today's history, injuries or results.
import {readFile} from "node:fs/promises";
import {predictPlayerBreakdown,modelVersion} from "../assets/predictions.mjs";
import {metrics} from "./prediction-audit.mjs";
const summary=JSON.parse(await readFile(new URL("../data/predictions/summary.json",import.meta.url)));
const rows=[],budgets=[];
for(const report of summary.reports.filter(r=>r.modelVersion==="components-v3-history" && r.gameweek<=13)) {
  const stem=`../data/predictions/${report.season}-gw${report.gameweek}`;
  const snapshot=JSON.parse(await readFile(new URL(stem+".json",import.meta.url)));
  const actual=JSON.parse(await readFile(new URL(stem+".result.json",import.meta.url)));
  const players=snapshot.players.map(p=>p.inputs), byId=new Map(actual.rows.map(p=>[p.id,p]));
  const teams=new Map();
  for(const player of players) {
    const result=predictPlayerBreakdown({player,players,fixtures:snapshot.fixtures,gameweek:snapshot.gameweek,completedGameweeks:snapshot.completedGameweeks});
    const a=byId.get(player.id);
    if(!Number.isFinite(a?.actual))continue;
    rows.push({...a,predicted:result.total,v3:a.predicted,gw:snapshot.gameweek,owned:Number(player.selected_by_percent)>=5,
      expectedMinutes:result.fixtures.reduce((s,f)=>s+f.expectedMinutes,0)});
    for(const f of result.fixtures) {
      const key=`${snapshot.gameweek}:${f.fixtureId}:${player.team}`;
      if(!teams.has(key))teams.set(key,{key,minutes:0,keeperMinutes:0});
      teams.get(key).minutes+=f.expectedMinutes;
      if(player.element_type===1)teams.get(key).keeperMinutes+=f.expectedMinutes;
    }
  }
  budgets.push(...teams.values());
}
const compare=rs=>({v4:metrics(rs),v3:metrics(rs.map(r=>({...r,predicted:r.v3})))});
const periods=Object.fromEntries([["GW6-10",6,10],["GW11-13",11,13],["GW6-13",6,13]].map(([name,lo,hi])=>{
  const r=rows.filter(p=>p.gw>=lo&&p.gw<=hi);
  return [name,{all:compare(r),appeared:compare(r.filter(p=>p.minutes>0)),owned5:compare(r.filter(p=>p.owned))}];
}));
console.log(JSON.stringify({modelVersion,diagnosticOnly:true,
  limitation:"Uses only frozen inputs; recent match-log features absent from old snapshots are not retrospectively backfilled. These are reviewed development data, not an untouched test set.",
  budgets:{teamFixtures:budgets.length,over990:budgets.filter(t=>t.minutes>990+1e-8).length,keepersOver90:budgets.filter(t=>t.keeperMinutes>90+1e-8).length},periods},null,2));
