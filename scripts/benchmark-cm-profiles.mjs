// Descriptive comparisons of generated build features, not race-win fitting.
import { createServer } from "vite";
const count=Math.min(5000,Math.max(1,Math.round(Number(process.argv[2]??1000))));
const server=await createServer({configFile:false,server:{middlewareMode:true},appType:"custom",logLevel:"error"});
try {
  const {generateOpponents}=await server.ssrLoadModule("/src/data/generatedOpponents.ts");
  const {getCMOpponentProfile,cm22RoomSample}=await server.ssrLoadModule("/src/data/opponentProfiles.ts");
  const {catalog}=await server.ssrLoadModule("/src/data/catalog.ts");
  const ctx={track:catalog.tracks.find(t=>t.id==="gt-10611"),season:"winter",weather:"snowy",groundCondition:"soft",cmEventId:22};
  const profile=getCMOpponentProfile(ctx);
  const started=performance.now();
  const all=Array.from({length:count},(_,i)=>generateOpponents({...ctx,strength:"cm-profile",count:9,seed:"bench-"+i})).flat();
  const aces=all.filter(r=>r.buildName!=="CM Debuffer"),debuffs=all.filter(r=>r.buildName==="CM Debuffer");
  const ordinary=aces.filter(r=>r.buildName!=="CM Runaway");
  const pct=(v,n)=>Math.round(10000*v/n)/100;
  const style=(rows)=>Object.fromEntries(["front","pace","late","end"].map(s=>[s,pct(rows.filter(r=>r.strategy===s).length,rows.length)]));
  const expectedStyle=(weights)=>{const total=Object.values(weights).reduce((a,b)=>a+b,0);return Object.fromEntries(Object.entries(weights).map(([s,n])=>[s,pct(n,total)]))};
  const bands=Object.fromEntries(Object.entries(cm22RoomSample.statBands).map(([k,b])=>[k,b.map(([lo,hi,n])=>({range:[lo,hi],samplePct:pct(n,cm22RoomSample.aces),generatedPct:pct(ordinary.filter(r=>r.stats[k]>=lo&&r.stats[k]<=hi).length,ordinary.length)}))]));
  console.log(JSON.stringify({fields:count,runners:all.length,ms:Math.round(performance.now()-started),debuffer:{samplePct:pct(cm22RoomSample.debuffers,cm22RoomSample.appearances),generatedPct:pct(debuffs.length,all.length)},aceStyle:{sample:expectedStyle(profile.aceStyle),generated:style(aces)},debufferStyle:{sample:expectedStyle(profile.debufferStyle),generated:style(debuffs)},aptitude:{distanceS:{samplePct:pct(25199,cm22RoomSample.aces),generatedPct:pct(aces.filter(r=>r.aptitudes.distance.mile==="S").length,aces.length)},dirtS:{samplePct:pct(6885,cm22RoomSample.aces),generatedPct:pct(aces.filter(r=>r.aptitudes.surface.dirt==="S").length,aces.length)}},bands},null,2));
}finally{await server.close();}
