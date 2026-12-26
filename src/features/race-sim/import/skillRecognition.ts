import type { Worker } from "tesseract.js";
import { PSM } from "tesseract.js";
import { globalSkillOptions, unmodeledSourceSkillOptions } from "../../../data/skills";
import { screenshotScenarioSkillNames } from "../../../data/screenshotSkillVocabulary";
import { locateStatHeader } from "./statCrop";
import { ringModel, softRingModel } from "./ringModel";

export type SkillTile = { canvas: HTMLCanvasElement; ink: HTMLCanvasElement; fingerprint: Uint8Array; owner: boolean; partial: boolean };
type Band = { start: number; end: number };
const isTileColor = (r: number, g: number, b: number) =>
  (b - g > 12 && b - r > 4 && r > 130 && r < 247)
  || (r - g > 25 && g - b > 25 && r > 190)
  || (b - g > 20 && r - g > 20 && r > 200);

function crop(source: HTMLCanvasElement, x: number, y: number, w: number, h: number, scale = 1) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(h * scale));
  c.getContext("2d")!.drawImage(source, x, y, w, h, 0, 0, c.width, c.height);
  return c;
}
function inkMask(source: HTMLCanvasElement) {
  const c = crop(source, 0, 0, source.width, source.height, 3);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  for (let index = 0; index < img.data.length; index += 4) {
    const [r, g, b] = [img.data[index], img.data[index+1], img.data[index+2]];
    const v = r < 205 && g < 155 && b < 140 && r > b + 22 && r > g + 9 ? 0 : 255;
    img.data[index] = img.data[index+1] = img.data[index+2] = v; img.data[index+3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}
/** Preserve soft strokes for compressed or reduced-size captures. The
 * primary mask is deliberately binary; a secondary luminance/chroma ramp
 * gives OCR a second view without changing the original screenshot. */
function softInk(tile:SkillTile) {
  const source=tile.canvas;
  const c=crop(source,source.width*.14,0,source.width*.85,source.height,4);
  const ctx=c.getContext("2d",{willReadFrequently:true})!;
  const pixels=ctx.getImageData(0,0,c.width,c.height);
  for(let i=0;i<pixels.data.length;i+=4){
    const [r,g,b]=[pixels.data[i],pixels.data[i+1],pixels.data[i+2]];
    // Brown text has low green/blue and positive red chroma, while the
    // purple and gold tile backgrounds are substantially brighter.
    const strength=Math.min((235-r)/75,(200-g)/85,(185-b)/85,(r-b-5)/27,(r-g-2)/15);
    const value=Math.round(255*(1-Math.max(0,Math.min(1,strength))));
    pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=value;pixels.data[i+3]=255;
  }
  ctx.putImageData(pixels,0,0);
  return c;
}
function fingerprint(canvas: HTMLCanvasElement) {
  const c = crop(canvas, 0, 0, canvas.width, canvas.height);
  c.width = 96; c.height = 24;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(canvas, 0, 0, 96, 24);
  const d = ctx.getImageData(0, 0, 96, 24).data;
  return Uint8Array.from({length: 96 * 24}, (_, j) => d[j * 4] < 170 ? 1 : 0);
}
function closeFingerprint(a: SkillTile, b: SkillTile) {
  if (a.owner !== b.owner) return false;
  // Compare only across screenshots and require substantial text ink agreement.
  for(let dy=-3;dy<=3;dy++) for(let dx=-1;dx<=1;dx++){
    let diff=0,foreground=0;
    for(let y=0;y<24;y++) for(let x=0;x<96;x++){
      const v=a.fingerprint[y*96+x];
      const w=y+dy>=0&&y+dy<24&&x+dx>=0&&x+dx<96?b.fingerprint[(y+dy)*96+x+dx]:0;
      diff+=v!==w?1:0;foreground+=v||w?1:0;
    }
    if(foreground>20&&diff/foreground<.23) return true;
  }
  return false;
}

export function extractSkillTiles(canvas: HTMLCanvasElement, validatedBounds?: ReturnType<typeof locateStatHeader>): SkillTile[] {
  const ctx = canvas.getContext("2d", {willReadFrequently:true});
  if (!ctx) return [];
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const bounds = validatedBounds ?? locateStatHeader(image);
  if (!bounds) return [];
  const {left, width, bottom} = bounds;
  const {data, width: w, height:h} = image;
  const pixel = (x:number,y:number) => {
    const i = (Math.min(h-1, Math.max(0, Math.round(y))) * w + Math.min(w-1, Math.max(0,Math.round(x)))) * 4;
    return [data[i],data[i+1],data[i+2]];
  };
  function colored(column:number,y:number) {
    let yes = 0;
    for (const offset of [.33,.36,.39,.42,.45,.47]) {
      const [r,g,b] = pixel(left + width * (column*.5 + offset),y);
      if (isTileColor(r,g,b)) yes++;
    }
    return yes >= 3;
  }
  const scanStart = Math.max(0,Math.round(bottom + width*.36));
  // A user-supplied stitched/cropped panel can end immediately after its
  // last skill row. Do not reserve a fixed-height footer that may not exist.
  const scanEnd = Math.max(scanStart,Math.round(h-width*.015));
  const bands: Band[] = [];
  let start = -1, last = -1;
  for (let y=scanStart;y<=scanEnd;y++) {
    const active = y<scanEnd && (colored(0,y)||colored(1,y));
    if (active) { if(start<0) start=y; last=y; }
    if (start>=0 && (!active && y-last>width*.014 || y===scanEnd)) {
      const end=last+1;
      if(end-start>=width*.037 && end-start<=width*.12) bands.push({start,end});
      start=-1;
    }
  }
  // Ignore remote background stripes below the scrollable list.
  const clusters: Band[][] = [];
  for(const band of bands){
    const prev=clusters.at(-1);
    if(prev && band.start-prev.at(-1)!.end<width*.09) prev.push(band);
    else clusters.push([band]);
  }
  const rows=clusters.sort((a,b)=>b.length-a.length)[0] ?? [];
  if(rows.length<2) return [];
  const tiles: SkillTile[]=[];
  for (const row of rows) {
    const partial=(row.end-row.start)<width*.072;
    for(let col=0;col<2;col++){
      let votes=0, samples=0, pink=0;
      for(let y=row.start;y<row.end;y+=3){
        votes+=colored(col,y)?1:0; samples++;
        for(const off of [.36,.43,.47]){
          const [r,g,b]=pixel(left+width*(col*.5+off),y);
          if(r>205&&b>205&&r-g>22&&b-g>22) pink++;
        }
      }
      if(votes/samples<.48) continue;
      const x=left+width*(col*.5+.011);
      const owner=col===0 && pink/(samples*3)>.25;
      const tile=crop(canvas,x,row.start,width*.476,row.end-row.start);
      const label=crop(canvas,left+width*(col*.5+.078),row.start,width*.411,row.end-row.start);
      const ink=inkMask(label);
      tiles.push({canvas:tile,ink,fingerprint:fingerprint(ink),owner,partial});
    }
  }
  return tiles;
}

type ScrollPosition={offset:number;top:boolean;bottom:boolean};
/** Locate the two-tone scroll thumb and its rail beside the detected panel. */
export function skillScrollPosition(canvas:HTMLCanvasElement, validatedBounds?: ReturnType<typeof locateStatHeader>):ScrollPosition|undefined {
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  if(!ctx)return;
  const image=ctx.getImageData(0,0,canvas.width,canvas.height);
  const bounds=validatedBounds ?? locateStatHeader(image);
  if(!bounds)return;
  const {left,width,bottom}=bounds;
  const start=Math.max(0,Math.round(bottom+width*.355));
  // Inspect the full rail, not a fixed viewport-height slice. A stitched
  // list may have a rail extending beyond the standard panel dimensions;
  // truncating that rail could incorrectly certify top/bottom coverage.
  const end=canvas.height;
  let best:{position:ScrollPosition;score:number}|undefined;
  for(let x=Math.max(0,Math.round(left+width*.985));x<Math.min(canvas.width,left+width*1.023);x++){
    const pixels=Array.from({length:end-start},(_,i)=>{
      const k=((start+i)*canvas.width+x)*4;
      const [r,g,b]=[image.data[k],image.data[k+1],image.data[k+2]];
      if(r>=105&&r<=145&&g>=100&&g<=145&&b>=120&&b<=165&&b-g>=9&&b-g<=30)return 2;
      if(r>=195&&r<=228&&g>=195&&g<=227&&b>=205&&b<=233&&b-g>=3&&b-g<=20)return 1;
      return 0;
    });
    // Require one contiguous rail, allowing small compression gaps.
    let first=-1,last=-1;
    const runs:{first:number;last:number}[]=[];
    for(let i=0;i<=pixels.length;i++){
      if(pixels[i]){if(first<0)first=i;last=i;}
      if(first>=0&&(!pixels[i]&&i-last>3||i===pixels.length)){
        runs.push({first,last});first=-1;
      }
    }
    for(const rail of runs){
      const length=rail.last-rail.first+1;
      if(rail.last>=pixels.length-4)continue;
      if(length<width*.65||length>width*.80||Math.abs(start+rail.first-(bottom+width*.405))>width*.045)continue;
      let thumbFirst=-1,thumbLast=-1,count=0;
      for(let i=rail.first;i<=rail.last;i++)if(pixels[i]===2){if(thumbFirst<0)thumbFirst=i;thumbLast=i;count++;}
      if(count<width*.15||count/(thumbLast-thumbFirst+1)<.94)continue;
      const leading=thumbFirst-rail.first,trailing=rail.last-thumbLast;
      if(pixels.slice(rail.first,thumbFirst).filter(v=>v===1).length<leading*.84||pixels.slice(thumbLast+1,rail.last+1).filter(v=>v===1).length<trailing*.84)continue;
      const tolerance=Math.max(4,Math.round(width*.006));
      const position={offset:leading/Math.max(1,leading+trailing),top:leading<=tolerance,bottom:trailing<=tolerance};
      const score=length-count*.01;
      if(!best||score>best.score)best={position,score};
    }
  }
  return best?.position;
}

type Answer = { name:string; level:string; isOwner:boolean };
const lexicon = [...new Set([...globalSkillOptions,...unmodeledSourceSkillOptions].map(s=>s.name))];
const sourceOnlyNames = unmodeledSourceSkillOptions.map(skill=>skill.name);
const observedUnmappedNames = [...new Set([...screenshotScenarioSkillNames.filter(name=>!lexicon.includes(name)), ...sourceOnlyNames])];
function normalize(value:string){ return value.toLowerCase().normalize("NFKD").replace(/[’‘]/g,"'").replace(/[^a-z0-9○◎×]/g,""); }
function distance(a:string,b:string){
  let previous=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){
    const next=[i];
    for(let j=1;j<=b.length;j++) next[j]=Math.min(next[j-1]+1,previous[j]+1,previous[j-1]+(a[i-1]===b[j-1]?0:1));
    previous=next;
  }
  return previous[b.length];
}
/** Classify the trailing ring from the final text line, never from OCR's O/0 guess. */
export function classifyRank(ink:HTMLCanvasElement): "○"|"◎"|undefined {
  const {width:w,height:h}=ink;
  const d=ink.getContext("2d",{willReadFrequently:true})!.getImageData(0,0,w,h).data;
  const dark=(x:number,y:number)=>d[(y*w+x)*4]<128;
  const rows=Array.from({length:h},(_,y)=>{let n=0;for(let x=0;x<w;x++)if(dark(x,y))n++;return n;});
  let y1=h-1;while(y1>=0&&rows[y1]<2)y1--;
  if(y1<0) return;
  let y0=y1;while(y0>0&&(rows[y0-1]>=2||rows[y0-2]>=2||rows[y0-3]>=2))y0--;
  if(y1-y0<12) return;
  const columns=Array.from({length:w},(_,x)=>{let n=0;for(let y=y0;y<=y1;y++)if(dark(x,y))n++;return n;});
  let x1=w-1;while(x1>=0&&columns[x1]<2)x1--;
  let x0=x1;while(x0>0&&[1,2,3,4].some(gap=>columns[x0-gap]>=2))x0--;
  const gw=x1-x0+1;
  if(gw<12||gw>h*.75) return;
  let gy0=y1,gy1=y0;
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)if(dark(x,y)){gy0=Math.min(gy0,y);gy1=Math.max(gy1,y);}
  const gh=gy1-gy0+1;
  if(gw/gh<.65||gw/gh>1.4||gh<12)return;
  // Calibrated radial ink occupancy separates the inner ring from the outer
  // ring, even when JPEG compression breaks the strokes into fragments.
  let centerInk=0,centerArea=0,innerInk=0,innerArea=0,outerInk=0,outerArea=0,cornerInk=0,cornerArea=0;
  for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){
    const radius=Math.hypot((x-(gw-1)/2)/(gw/2),(y-(gh-1)/2)/(gh/2));
    const value=Number(dark(x+x0,y+gy0));
    if(radius<.30){centerArea++;centerInk+=value;}
    if(radius>=.48&&radius<.70){innerArea++;innerInk+=value;}
    if(radius>=.85&&radius<1.05){outerArea++;outerInk+=value;}
    if(radius>=1.05&&radius<1.4){cornerArea++;cornerInk+=value;}
  }
  if(centerInk/centerArea>.10||outerInk/outerArea<.25||cornerInk/cornerArea>.25)return;
  const inner=innerInk/innerArea;
  if(inner<=ringModel.singleMax)return "○";
  if(inner>=ringModel.doubleMin)return "◎";
}
/** A relaxed grayscale radial profile is useful only when the strict
 * binary glyph model abstained. Compression can erase the thinner
 * single-ring stroke, so this model has its own explicit shape gates. */
function softRadialProfile(ink:HTMLCanvasElement, threshold:number) {
  const {width:w,height:h}=ink;
  const d=ink.getContext("2d",{willReadFrequently:true})!.getImageData(0,0,w,h).data;
  const tone=(x:number,y:number)=>d[(y*w+x)*4];
  const dark=(x:number,y:number)=>tone(x,y)<threshold;
  const rows=Array.from({length:h},(_,y)=>{let n=0;for(let x=0;x<w;x++)if(dark(x,y))n++;return n;});
  let y1=h-1;while(y1>=0&&rows[y1]<2)y1--;
  if(y1<0)return;
  let y0=y1;while(y0>0&&[1,2,3,4].some(gap=>rows[y0-gap]>=2))y0--;
  if(y1-y0<12)return;
  const columns=Array.from({length:w},(_,x)=>{let n=0;for(let y=y0;y<=y1;y++)if(dark(x,y))n++;return n;});
  let x1=w-1;while(x1>=0&&columns[x1]<2)x1--;
  let x0=x1;while(x0>0&&[1,2,3,4,5,6].some(gap=>columns[x0-gap]>=2))x0--;
  const gw=x1-x0+1;
  if(gw<8||gw>h*.75)return;
  let gy0=y1,gy1=y0;
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)if(dark(x,y)){gy0=Math.min(gy0,y);gy1=Math.max(gy1,y);}
  const gh=gy1-gy0+1;
  if(gh<8||gw/gh<.65||gw/gh>1.4)return;
  const area=[0,0,0,0], binary=[0,0,0,0], gray=[0,0,0,0];
  for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){
    const radius=Math.hypot((x-(gw-1)/2)/(gw/2),(y-(gh-1)/2)/(gh/2));
    const j=radius<.30?0:radius>=.48&&radius<.70?1:radius>=.85&&radius<1.05?2:radius>=1.05&&radius<1.4?3:-1;
    if(j<0)continue;
    const v=tone(x+x0,y+gy0);area[j]++;binary[j]+=Number(v<threshold);gray[j]+=(255-v)/255;
  }
  if(area.some(n=>!n))return;
  return {binary:binary.map((n,i)=>n/area[i]),gray:gray.map((n,i)=>n/area[i])};
}
export function classifySoftRank(ink:HTMLCanvasElement):"○"|"◎"|undefined {
  const double=softRadialProfile(ink,245);
  const single=softRadialProfile(ink,252);
  const doubleRank=double&&double.binary[0]<=.22&&double.binary[3]<=.35&&double.binary[2]>=.4&&double.binary[1]>=.6&&double.gray[1]>=softRingModel.doubleMin;
  const singleRank=single&&single.binary[0]<=.10&&single.binary[3]<=.20&&single.binary[1]<=.05&&single.gray[1]<=.005&&single.binary[2]>=.35&&single.gray[2]>=.025;
  if(doubleRank&&!singleRank)return "◎";
  if(singleRank&&!doubleRank)return "○";
}
export function matchSkillTile(text:string, confidence:number, ownerUniqueName?:string, ownerTile=false,rank?:"○"|"◎",exactOnly=false): Answer|null {
  const levelMatch=text.match(/\b(?:Lvl?|Lvi|LvI)\s*[:.]?\s*([1-6])\b/i);
  const cleaned=text.replace(/\b(?:Lvl?|Lvi|LvI)\s*[:.]?\s*[1-6]\b/gi,"").trim().replace(/\s+/g," ");
  const query=normalize(cleaned);
  if(query.length<3 || confidence<45) return null;
  // Directly documented display names absent from the simulation catalog:
  // retain only an exact reading, with a common isolated capital-I OCR
  // confusion allowed. Never fuzzy-match these names or invent effects.
  const nameKey=(value:string)=>value.toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/g," ").trim();
  const sourceKey=nameKey(cleaned).replace(/^[|1l] /,"i ");
  const observed=observedUnmappedNames.find(name=>nameKey(name)===sourceKey);
  if(observed)return confidence>=85?{name:observed,level:"",isOwner:false}:null;
  // An incomplete ring is sometimes OCR'd as T or CT. Only discard this
  // extra token when the independent glyph model saw a ring and the base
  // is an exact catalog name; never fuzzy-match a ranked skill.
  const rankSuffix=rank&&confidence>=65?/\s+(?:[○◎©®0oOcC_uUTt]{1,3})$/:/\s+(?:[○◎©®0oOcC_uU]+)$/;
  const ringBase=cleaned.replace(rankSuffix,"").trim();
  const ringCandidates=lexicon.filter(n=>/[○◎]$/.test(n)&&(normalize(n.slice(0,-1))===normalize(ringBase)||normalize(n.slice(0,-1))===query));
  if(ringCandidates.length){
    if(!rank&&!/[○◎]$/.test(cleaned))return null;
    const selected=rank??cleaned.slice(-1);
    const target=ringCandidates.find(n=>n.endsWith(selected));
    if(target)return {name:target,level:"",isOwner:false};
    return null;
  }
  // Copyright-style OCR punctuation must never resolve a negative (×) skill.
  if(/[©®]$/.test(cleaned))return null;

  const candidates=[...new Set([...lexicon,...(ownerUniqueName?[ownerUniqueName]:[])])];
  const exact=candidates.filter(name=>normalize(name)===query);
  if(exact.length===1) return {name:exact[0],level:levelMatch?.[1]??"",isOwner:(ownerTile||!!levelMatch)&&(!ownerUniqueName||normalize(ownerUniqueName)===query)};
  if(exactOnly)return null;
  // Do not guess a circle rank from OCR O/0/copyright lookalikes.
  const ranked=candidates.map(name=>({name,edit:distance(query,normalize(name))})).sort((a,b)=>a.edit-b.edit);
  const best=ranked[0], second=ranked[1];
  if(!best || !second || sourceOnlyNames.includes(best.name) || /[○◎]/.test(best.name) || /○|◎/.test(cleaned) || confidence<48 || best.edit>Math.min(3,Math.max(1,Math.floor(query.length*.12))) || second.edit-best.edit<2) return null;
  return {name:best.name,level:levelMatch?.[1]??"",isOwner:(ownerTile||!!levelMatch)&&(!ownerUniqueName||normalize(ownerUniqueName)===normalize(best.name))};
}

async function readOwnerLevel(tile:SkillTile,worker:Worker,signal:AbortSignal,ownerUniqueName?:string):Promise<Answer|null> {
  // The rainbow owner tile has a reserved level region at its far right.
  // Read the title and the level independently: a random number in a skill
  // name is not sufficient evidence for setting the owner's skill level.
  const {ink}=tile;
  signal.throwIfAborted();
  const title=crop(ink,0,0,ink.width*.76,ink.height);
  const {data:titleData}=await worker.recognize(title);
  const identity=matchSkillTile(titleData.text,titleData.confidence,ownerUniqueName,true);
  if(!identity?.isOwner)return null;
  signal.throwIfAborted();
  const level=crop(ink,ink.width*.74,0,ink.width*.26,ink.height);
  await worker.setParameters({tessedit_pageseg_mode:PSM.SINGLE_LINE,tessedit_char_whitelist:""});
  try{
    const {data}=await worker.recognize(level);
    const value=data.text.match(/^\s*(?:L[vV][lI1]?)\s*([1-6])\s*$/i)?.[1];
    return value&&data.confidence>=45?{...identity,level:value}:null;
  }finally{
    await worker.setParameters({tessedit_pageseg_mode:PSM.SINGLE_BLOCK,tessedit_char_whitelist:""});
  }
}

export async function recognizeSkillPanels(canvases: HTMLCanvasElement[], worker: Worker, signal: AbortSignal, onProgress:(msg:string)=>void, ownerUniqueName?:string, validatedBounds?: readonly ReturnType<typeof locateStatHeader>[]): Promise<{skills:string[];uniqueSkillLevel:string;unresolved:string[];tileCount:number;composite:Blob|null;warnings:string[];coverageComplete:boolean|undefined}> {
  const ordered=canvases.map((canvas,i)=>({tiles:extractSkillTiles(canvas,validatedBounds?.[i]),scroll:skillScrollPosition(canvas,validatedBounds?.[i])}));
  if(ordered.every(page=>page.scroll))ordered.sort((a,b)=>a.scroll!.offset-b.scroll!.offset);
  else ordered.sort((a,b)=>Number(b.tiles.some(tile=>tile.owner))-Number(a.tiles.some(tile=>tile.owner)));
  const pages=ordered.map(page=>page.tiles);
  const warnings:string[]=[];
  const unique:SkillTile[]=[];
  let uncertainOverlap=false;
  let previous:SkillTile[]|undefined;
  for(const page of pages){
    if(!unique.length){unique.push(...page);previous=page;continue;}
    const seenBefore=[...unique];
    const pairs=page.map(tile=>seenBefore.findIndex(prev=>closeFingerprint(prev,tile)));
    const matches=page.filter(tile=>previous?.some(prev=>closeFingerprint(prev,tile))).length;
    previous=page;
    if(matches<2){uncertainOverlap=true;unique.push(...page);continue;}
    for(const [i,tile] of page.entries()){
      const prev=pairs[i];
      if(prev>=0){
        if(seenBefore[prev].partial&&!tile.partial)unique[unique.indexOf(seenBefore[prev])]=tile;
        continue;
      }
      unique.push(tile);
    }
  }
  if(pages.some(p=>!p.length)) warnings.push("One or more screenshots have no recognized skill tiles.");
  if(uncertainOverlap) warnings.push("Some skill panels have no confirmed visual overlap; check for missed rows.");
  // Place the owner tile first when visible, without asserting unseen rows.
  const ownerIdx=unique.findIndex(tile=>tile.owner);
  if(ownerIdx>0) unique.unshift(...unique.splice(ownerIdx,1));
  if(!unique.length) return {skills:[],uniqueSkillLevel:"",unresolved:[],tileCount:0,composite:null,warnings,coverageComplete:undefined};
  const compositeCanvas=document.createElement("canvas");
  compositeCanvas.width=640; compositeCanvas.height=Math.ceil(unique.length/2)*72;
  const compositeCtx=compositeCanvas.getContext("2d")!; compositeCtx.fillStyle="#f5f5f5"; compositeCtx.fillRect(0,0,compositeCanvas.width,compositeCanvas.height);
  unique.forEach((tile,index)=>compositeCtx.drawImage(tile.canvas,(index%2)*320,Math.floor(index/2)*72,316,68));
  const composite=await new Promise<Blob|null>(resolve=>compositeCanvas.toBlob(resolve,"image/png"));
  const skills=new Set<string>(), unresolved:string[]=[]; const levels=new Set<string>();
  await worker.setParameters({tessedit_char_whitelist:"", tessedit_pageseg_mode:PSM.SINGLE_BLOCK});
  for(const [i,tile] of unique.entries()){
    signal.throwIfAborted();
    onProgress(`Reading skill ${i+1} of ${unique.length}`);
    const {data}=await worker.recognize(tile.ink);
    const rank=classifyRank(tile.ink);
    let answer=matchSkillTile(data.text,data.confidence,ownerUniqueName,tile.owner,rank);
    if(!answer&&!tile.partial){
      signal.throwIfAborted();
      const soft=softInk(tile);
      const recoveredRank=rank??classifySoftRank(soft);
      if(recoveredRank&&data.confidence>=70)answer=matchSkillTile(data.text,data.confidence,ownerUniqueName,tile.owner,recoveredRank,true);
      if(!answer){
        const {data:retry}=await worker.recognize(soft);
        const candidate=retry.confidence>=70?matchSkillTile(retry.text,retry.confidence,ownerUniqueName,tile.owner,recoveredRank,true):null;
        if(candidate)answer=candidate;
      }
    }
    if(tile.owner&&(!answer?.isOwner||!answer.level)){
      const recovered=await readOwnerLevel(tile,worker,signal,ownerUniqueName);
      if(recovered)answer=recovered;
    }
    if(answer){
      if(answer.isOwner){if(answer.level)levels.add(answer.level);else unresolved.push("Owner unique skill level unreadable");}
      else if(!ownerUniqueName||normalize(answer.name)!==normalize(ownerUniqueName)) skills.add(answer.name);
    } else unresolved.push(data.text.trim().replace(/\s+/g," ") || `Unread tile ${i+1}`);
  }
  if(!levels.size)warnings.push("Owner unique skill tile not visible; include the top of the list.");
  const allPositions=ordered.every(page=>page.scroll);
  const coverageComplete=allPositions?Boolean(ordered[0]?.scroll?.top&&ordered.at(-1)?.scroll?.bottom&&!uncertainOverlap&&pages.every(p=>p.length)&&levels.size===1):undefined;
  if(coverageComplete!==true)warnings.push("Skill coverage is not confirmed. Include the top and bottom of the scrollable list and review unread tiles.");
  return {skills:[...skills],uniqueSkillLevel:levels.size===1?[...levels][0]:"",unresolved:[...new Set(unresolved)],tileCount:unique.length,composite,warnings,coverageComplete};
}
