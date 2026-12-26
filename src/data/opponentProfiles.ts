import type { GroundCondition, RaceSeason, Track, Weather } from "../domain/race/engines/v3/types";
import type { StatBlock, StatKey, Strategy } from "../domain/uma/types";

export type ProfileRole = "ace" | "debuffer" | "runaway";
export type ProfileContext = { track: Track; season?: RaceSeason; weather?: Weather; groundCondition?: GroundCondition; cmEventId?: number };
type StyleWeights = Record<Strategy, number>;
type Band = readonly [min: number, max: number, count: number];
type StatBands = Record<StatKey, readonly Band[]>;

export type CMProfile = {
  id: string;
  label: string;
  evidence: "room-sample" | "guide";
  sourceUrl: string;
  /** Old cup evidence applies only to cards/skills released by that snapshot. */
  releaseCutoff?: string;
  scenario: "grand-concert" | "grandmasters";
  stats: StatBlock;
  staminaByStyle?: StyleWeights;
  aceStyle: StyleWeights;
  debufferStyle: StyleWeights;
  debufferRate: number;
  runawayRate: number;
  distanceS: number;
  surfaceS: number;
  skillCount: number;
  observedBands?: StatBands;
};

const gmCaps: StatBlock = {speed:1500, stamina:1400, power:1500, guts:1300, wit:1300};
export const cm22RoomSample = {
  rooms: 6197, appearances: 55773, aces: 42585, debuffers: 13188, differentBuilds: 7841,
  observedDate: "2026-11-09–15",
  /** Front includes the 910 Runaway aces; these are appearances, not unique players. */
  aceStyles: {front:12098, pace:14938, late:3948, end:11601},
  /** Rounded source percentages, with Runaway folded into front. */
  debuffStyles: {front:8, pace:8, late:52, end:33},
  statBands: {
    speed: [[850,1399,1989],[1400,1499,5030],[1500,1549,7566],[1550,1599,9198],[1600,1649,18536],[1650,1696,266]],
    stamina: [[300,499,2859],[500,549,5083],[550,599,10398],[600,649,14767],[650,699,7182],[700,799,2090],[800,1000,206]],
    power: [[650,999,1842],[1000,1099,5982],[1100,1199,13309],[1200,1299,19921],[1300,1396,1531]],
    guts: [[300,499,1000],[500,599,16056],[600,699,20753],[700,799,3486],[800,1100,1290]],
    wit: [[500,899,3608],[900,999,6028],[1000,1099,11788],[1100,1199,11875],[1200,1299,8825],[1300,1396,461]],
  } satisfies StatBands,
} as const;
const cm22: CMProfile = {
  id:"cm22-room-sample", label:"CM22 room sample", evidence:"room-sample",
  sourceUrl:"https://mihonostudios.com/reports/cm22-room-matches",
  releaseCutoff:"2026-11-15", scenario:"grand-concert", stats:{speed:1584,stamina:608,power:1196,guts:614,wit:1091},
  aceStyle:cm22RoomSample.aceStyles, debufferStyle:cm22RoomSample.debuffStyles,
  debufferRate:cm22RoomSample.debuffers/cm22RoomSample.appearances,
  runawayRate:910/cm22RoomSample.aceStyles.front,
  distanceS:25199/cm22RoomSample.aces, surfaceS:6885/cm22RoomSample.aces, skillCount:14,
  observedBands:cm22RoomSample.statBands,
};
const cm23: CMProfile = {
  id:"cm23-guide",label:"CM23 guide estimate",evidence:"guide",sourceUrl:"https://neouniver.se/moomoocows/guides/cm23-satsukisho",scenario:"grandmasters",
  releaseCutoff:"2026-12-24",stats:{speed:1500,stamina:750,power:1200,guts:800,wit:1200},
  staminaByStyle:{front:750,pace:800,late:700,end:750},
  // These are synthetic weights. Partial outfit-popularity observations do not
  // establish the full lobby distribution or actual tournament win rates.
  aceStyle:{front:43,pace:37,late:8,end:12}, debufferStyle:{front:5,pace:10,late:35,end:50},
  debufferRate:.25,runawayRate:.14,distanceS:.60,surfaceS:.14,skillCount:15,
};
const cm24: CMProfile = {
  id:"cm24-guide",label:"CM24 guide estimate",evidence:"guide",sourceUrl:"https://neouniver.se/moomoocows/guides/cm24-tennosho-spring",scenario:"grandmasters",
  stats:{speed:1500,stamina:1200,power:1100,guts:1100,wit:1100},
  staminaByStyle:{front:1200,pace:1300,late:1100,end:1200},
  aceStyle:{front:17,pace:20,late:38,end:25}, debufferStyle:{front:5,pace:15,late:40,end:40},
  debufferRate:.22,runawayRate:.06,distanceS:.60,surfaceS:.12,skillCount:15,
};

export function getCMOpponentProfile(context: ProfileContext): CMProfile {
  const {track,season,weather,groundCondition,cmEventId} = context;
  // Never label a different cup or custom conditions as the measured sample.
  if (cmEventId === 22 && track.id === "gt-10611" && season === "winter" && weather === "snowy" && groundCondition === "soft") return cm22;
  if (cmEventId === 23 && track.id === "gt-10504" && season === "spring" && weather === "sunny" && groundCondition === "firm") return cm23;
  if ((cmEventId === undefined || cmEventId === 24) && track.venue === "Kyoto" && track.surface === "turf" && track.distanceMeters === 3200) return cm24;
  const distance = track.distanceCategory;
  const stats: StatBlock = {
    speed:1500, stamina:Math.min(1300,Math.max(420,Math.round(400+(track.distanceMeters-1200)*.4))),
    power:distance === "long" ? 1100 : 1200, guts:distance === "long" ? 1000 : 800, wit:1150,
  };
  const aceStyle = { sprint:{front:12,pace:41,late:17,end:30}, mile:{front:27,pace:32,late:19,end:22}, medium:{front:31,pace:31,late:18,end:20}, long:{front:19,pace:20,late:36,end:25} }[distance];
  return {
    id:"course-guide",label:"Course guide estimate",evidence:"guide",sourceUrl:"https://gametora.com/umamusume/grand-masters",scenario:"grandmasters",
    stats,aceStyle,debufferStyle:{front:5,pace:10,late:45,end:40},
    debufferRate:distance === "sprint" ? .08 : distance === "mile" ? .18 : .22,runawayRate:.08,distanceS:.55,surfaceS:.12,skillCount:14,
  };
}

/** Guide-based budgets use base caps, except CM22 measured bands explicitly
 * include lineage uncaps. These are generation bounds, not game hard caps. */
export function profileStatCaps(profile: CMProfile): StatBlock {
  if (profile.evidence === "room-sample") return {speed:1696,stamina:1396,power:1396,guts:1596,wit:1396};
  return gmCaps;
}

function statFromBand(bands: readonly Band[], q: number): number {
  const count = bands.reduce((sum,band)=>sum+band[2],0);
  let draw = Math.min(.999999999,Math.max(0,q))*count;
  for(const [min,max,n] of bands){
    if(draw < n) return Math.round(min+(max-min)*draw/n);
    draw-=n;
  }
  return bands[bands.length-1][1];
}

export function profileStats(profile: CMProfile, role: ProfileRole, strategy: Strategy, random: ()=>number): StatBlock {
  const stats = {...profile.stats};
  const q = random();
  const shared = (q-.5)*2;
  const jitter = (width:number)=>(random()-.5)*2*width;
  const clamp = (n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
  if(role === "debuffer"){
    // Role stats are modeled, not measured by the aggregate report. Some
    // dedicated debuff builds deliberately retain poor course aptitudes.
    return {
      speed:Math.round(650+shared*130+jitter(100)),
      stamina:Math.round(400+shared*80+jitter(65)),
      power:Math.round(550+shared*120+jitter(75)),
      guts:Math.round(450+shared*90+jitter(75)),
      wit:Math.round(clamp(1120+shared*130+jitter(85),850,profileStatCaps(profile).wit)),
    };
  }
  if(profile.observedBands){
    // A shared quantile for some stats retains their empirical marginal
    // histograms while giving synthetic builds a plausible correlated spread.
    for(const stat of Object.keys(stats) as StatKey[])stats[stat]=statFromBand(profile.observedBands[stat],random()<.55?q:random());
    if(role === "runaway")stats.stamina+=Math.round(80+random()*80);
  } else {
    const trade = jitter(100);
    stats.speed += -55+shared*95-trade*.35+jitter(35);
    stats.stamina = (profile.staminaByStyle?.[strategy] ?? stats.stamina+(strategy === "pace" ? 50 : strategy === "front" ? 25 : 0)) + shared*80+trade+jitter(70);
    stats.power += -35+shared*100-trade*.40+jitter(75);
    stats.guts += -40+shared*120+jitter(100);
    stats.wit += -30+shared*90+jitter(70);
    if(role === "runaway")stats.stamina+=Math.round(100+random()*100);
  }
  const caps = profileStatCaps(profile);
  for(const stat of Object.keys(stats) as StatKey[])stats[stat]=Math.round(clamp(stats[stat],150,caps[stat]));
  return stats;
}
