import workerPath from "tesseract.js/dist/worker.min.js?url";
import corePath from "tesseract.js-core/tesseract-core-lstm.wasm.js?url";
import { characterTemplates } from "../../../data/characters";
import { matchScreenshotCard, parseScreenshotText, screenshotStats, screenshotAptitudes, type ScreenshotDraft } from "../../../data/screenshotImport";
import { recognizeHeader, resolveStatCandidate } from "./headerRecognition";
import { recognizeSkillPanels } from "./skillRecognition";
import { mergeBatchHeaders, uniqueSkillNames, type BatchHeader } from "./screenshotBatch";

export type ScreenshotRecognitionResult = {
  draft: ScreenshotDraft;
  rawText: string;
  confidence: number | null;
  unresolvedSkills: string[];
  warnings: string[];
  composite: Blob | null;
  coverageComplete: boolean | undefined;
  fileCount: number;
};

/** Only report application milestones to the UI. Tesseract's independent
 * sub-operation counters reset on each crop, so they aren't overall progress. */
export type ScreenshotScanProgress =
  | { stage: "prepare"; total: number }
  | { stage: "details"; image: number; total: number }
  | { stage: "skills" };

const supported = new Set(["image/png", "image/jpeg", "image/webp"]);
const maxFileBytes=12*1024*1024;
const maxPixels=24_000_000;
const maxBatchPixels=48_000_000;

async function decode(file: Blob, signal: AbortSignal) {
  signal.throwIfAborted();
  if (!supported.has(file.type) || !file.size || file.size>maxFileBytes) throw new Error("Choose PNG, JPEG or WebP images up to 12 MB each.");
  const bitmap=await createImageBitmap(file);
  try {
    signal.throwIfAborted();
    if (!bitmap.width || !bitmap.height || bitmap.width*bitmap.height>maxPixels) throw new Error("Screenshot is too large (24 megapixels max).");
    const canvas=document.createElement("canvas");canvas.width=bitmap.width;canvas.height=bitmap.height;
    const context=canvas.getContext("2d",{willReadFrequently:true});
    if(!context)throw new Error("Unable to open screenshot.");
    context.drawImage(bitmap,0,0);
    return canvas;
  } finally {bitmap.close();}
}

/** One local OCR worker per batch. Resolve repeated headers before joining
 * skill crops, then OCR the distinct tiles in the verified same-build panel. */
export async function recognizeScreenshots(files: Blob[], signal: AbortSignal, onProgress: (progress: ScreenshotScanProgress)=>void): Promise<ScreenshotRecognitionResult> {
  if(!files.length||files.length>8)throw new Error("Choose 1–8 screenshots of the same build.");
  onProgress({stage:"prepare",total:files.length});
  const canvases:HTMLCanvasElement[]=[];
  let pixels=0;
  for(const file of files){
    const canvas=await decode(file,signal);
    pixels+=canvas.width*canvas.height;
    if(pixels>maxBatchPixels)throw new Error("Combined screenshots are too large. Try a smaller batch.");
    canvases.push(canvas);
  }
  const {createWorker,PSM}=await import("tesseract.js");
  signal.throwIfAborted();
  const worker=await createWorker("eng",1,{
    workerPath:new URL(workerPath,window.location.href).href,
    corePath:new URL(corePath,window.location.href).href,
    workerBlobURL:false,
    langPath:new URL("./ocr/",document.baseURI).href,
    errorHandler:()=>{},
  });
  let terminated=false;
  const close=async()=>{if(!terminated){terminated=true;await worker.terminate().catch(()=>{});}};
  const abort=()=>{void close();};
  signal.addEventListener("abort",abort,{once:true});
  try {
    const headers: BatchHeader[]=[];
    const validatedBounds: Awaited<ReturnType<typeof recognizeHeader>>["bounds"][]=[];
    for(const [i,canvas] of canvases.entries()){
      signal.throwIfAborted();
      onProgress({stage:"details",image:i+1,total:canvases.length});
      await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT,tessedit_char_whitelist:""});
      const {data}=await worker.recognize(canvas);
      signal.throwIfAborted();
      const draft=parseScreenshotText(data.text);
      const h=await recognizeHeader(canvas,worker,signal,()=>{},data.text);
      validatedBounds.push(h.bounds);
      const warnings=[...h.warnings];
      for(const [i,key] of screenshotStats.entries()){
        const v=h.statCandidates[i];
        if(v&&draft.stats[key]&&draft.stats[key]!==v)warnings.push(`${key} differed in text and localized digit recognition; review the digit crop reading.`);
        draft.stats[key]=resolveStatCandidate(draft.stats[key],v,h.localizedStats);
      }
      for(const key of screenshotAptitudes){
        const v=h.aptitudeCandidates[key];
        if(v&&/^[GFEDCBAS]$/.test(v)){
          if(draft.aptitudes[key]&&draft.aptitudes[key]!==v) warnings.push(`${key} grade differed in text and visual recognition; review the visual reading.`);
          draft.aptitudes[key]=v;
        }
      }
      const card=h.character&&h.variant?{character:h.character,variant:h.variant}:matchScreenshotCard(h.cardText);
      if(card){
        if(draft.character&&draft.character.toLowerCase()!==card.character.toLowerCase()){
          draft.character="";draft.variant="";warnings.push("Character readings disagree; verify the card.");
        }else{
          draft.character=card.character;draft.variant=card.variant;
        }
      }
      headers.push({draft,text:data.text,confidence:data.confidence,warnings});
    }
    onProgress({stage:"skills"});
    const merged=mergeBatchHeaders(headers);
    if(merged.accepted.length!==files.length)throw new Error(merged.warnings.filter(w=>w.includes("not combined")).join(" ") || "Could not verify all screenshots show the same build.");
    const draft=merged.draft;
    const accepted=merged.accepted.map(i=>canvases[i]);
    const currentCard=characterTemplates.find(c=>c.name.toLowerCase()===draft.character.toLowerCase()&&(c.variant??c.outfitTitle).toLowerCase()===draft.variant.toLowerCase());
    await worker.setParameters({tessedit_char_whitelist:""});
    const panel=await recognizeSkillPanels(accepted,worker,signal,()=>{},currentCard?.uniqueSkillName,merged.accepted.map(i=>validatedBounds[i]));
    signal.throwIfAborted();
    const fallback=uniqueSkillNames(draft.skills.split("\n"));
    // The catalog-resolved tile reads take priority; text-only fallback helps
    // synthetic/cropped input or a panel that was not detected at all.
    const resultSkills=uniqueSkillNames(panel.tileCount ? panel.skills : [...panel.skills,...fallback])
      .filter(name=>name!==currentCard?.uniqueSkillName);
    const unresolved=[...panel.unresolved];
    // Never silently activate both grades of a slotted skill.
    const byName=new Map<string,string[]>();
    for(const name of resultSkills){
      const key=name.replace(/\s*[○◎◯]$/,"").toLowerCase();
      byName.set(key,[...(byName.get(key)??[]),name]);
    }
    const conflicting=new Set<string>();
    for(const names of byName.values())if(names.length>1&&names.some(n=>/[○◎◯]$/.test(n))){
      names.forEach(n=>conflicting.add(n));unresolved.push(`Rank uncertain: ${names.join(" / ")}`);
    }
    draft.skills=resultSkills.filter(s=>!conflicting.has(s)).join("\n");
    if(panel.uniqueSkillLevel) {
      if(draft.uniqueSkillLevel&&draft.uniqueSkillLevel!==panel.uniqueSkillLevel){draft.uniqueSkillLevel="";merged.warnings.push("Unique level readings disagree; verify the level.");}
      else draft.uniqueSkillLevel=panel.uniqueSkillLevel;
    }
    // Owner chooses the build name and intended race strategy; neither is extracted.
    draft.buildName="";draft.strategy="";
    const confidence=headers.length?headers.reduce((sum,h)=>sum+(h.confidence??0),0)/headers.length:null;
    return {draft,rawText:headers.map((h,i)=>`Image ${i+1}:\n${h.text}`).join("\n\n"),confidence,unresolvedSkills:uniqueSkillNames(unresolved),warnings:uniqueSkillNames([...merged.warnings,...panel.warnings]),composite:panel.composite,coverageComplete:merged.accepted.length===files.length?panel.coverageComplete:false,fileCount:files.length};
  } finally {
    signal.removeEventListener("abort",abort);
    await close();
    // Release large decoded pixel buffers once the stitched preview exists.
    canvases.forEach(canvas=>{canvas.width=0;canvas.height=0;});
  }
}
