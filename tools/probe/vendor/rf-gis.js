// Copied for the D-066 probe only (not game code) from yashynvalerii-dev/radar_fox public/gis.js, commit 4ac68fe (2026-12-13).
// The Radar Fox repository is not changed. Loaded in a node:vm context by tools/probe/ofm-vs-broker.mjs.
"use strict";
/* Ported from STALKER GPS v0.1.0_b0009/src/services/gis.js.
   Keep source algorithm; adapt only scenario inputs, storage and Radar Fox outputs. */
const GIS_RULES=Object.freeze({version:2,maxOuter:1500,queryRadius:525,cacheCenterShift:25,cacheMs:7*86400000,maxBytes:5*1024*1024,maxElements:60000,
  requestGapMs:10*60000,dailyRequests:3,timeoutMs:25000,buildingBuffer:10,entranceHard:15,entranceSoft:25,railBuffer:12,step:35});
// A request that never reached a server (device offline, DNS/network down) is not a server failure:
// it must not start the provider cooldown or consume the request budget.
function gisOfflineError(){return Object.assign(Error(rfText('gisOffline','Нет интернета, а карта этого района ещё не сохранена. Включите интернет и нажмите «Повторить подготовку».')),{code:'OFFLINE'});}
function gisDeviceOffline(){return globalThis.navigator?.onLine===false;}
function gisRefundAttempt(b,reservedAt){
  b.attempts=(b.attempts||[]).filter(t=>t!==reservedAt);
  if(b.lastAttempt===reservedAt)b.lastAttempt=b.attempts.length?Math.max(...b.attempts):0;
  return b;
}
const GIS_PROVIDER='OPENSTREETMAP_MAP_API';
const GIS_ENDPOINT='https://api.openstreetmap.org/api/0.6/map.json';
// Reuse loaded OSM data only. Noise extraction never triggers network requests
// Placement filters remain unchanged; b0018 adds seeded selection and history penalties.
function gisNoiseSources(elements){
  const nodes=new Map(elements.filter(e=>e.type==='node'&&gisCoordinate(e)).map(e=>[e.id,e]));
  const sources=[];let omitted=0,points=0;
  for(const e of elements){
    const kind=e.tags?.power;
    if(!['line','minor_line','tower','pole','substation'].includes(kind))continue;
    if(e.tags.location==='underground'||e.tags.location==='underwater')continue;
    let geometry;
    if(e.type==='node'&&gisCoordinate(e))geometry=[{lat:e.lat,lon:e.lon}];
    else if(e.type==='way'){
      const raw=e.geometry||e.nodes?.map(id=>nodes.get(id));
      if(!raw||raw.length<2||raw.some(p=>!gisCoordinate(p))){omitted++;continue;}
      geometry=raw.map(p=>({lat:p.lat,lon:p.lon}));
    }else {omitted++;continue;}
    if(sources.length>=256||points+geometry.length>1024){omitted++;continue;}
    points+=geometry.length;
    sources.push({osmId:e.id,osmType:e.type,kind,voltage:e.tags.voltage||null,geometry,
      closed:e.type==='way'&&geometry.length>3&&geometry[0].lat===geometry.at(-1).lat&&geometry[0].lon===geometry.at(-1).lon});
  }
  return {version:1,sources,omitted,pointCount:points};
}
function gisCoordinate(p){return p&&Number.isFinite(p.lat)&&Math.abs(p.lat)<=90&&Number.isFinite(p.lon)&&Math.abs(p.lon)<=180;}
function gisLocal(origin,p){const R=6378137;return{x:(p.lon-origin.lon)*Math.PI/180*R*Math.cos(origin.lat*Math.PI/180),y:(p.lat-origin.lat)*Math.PI/180*R};}
function gisQuery(center,radius){
  // Original b0009 bbox calculation and GET URL.
  const dLat=radius/111320,dLon=radius/(111320*Math.max(.2,Math.cos(center.lat*Math.PI/180)));
  const values=[center.lon-dLon,center.lat-dLat,center.lon+dLon,center.lat+dLat];
  if(values[0]<-180||values[2]>180||values[1]<-90||values[3]>90)throw Error(rfText("s409","OSM: территория пересекает границу координат."));
  return GIS_ENDPOINT+'?bbox='+values.map(v=>v.toFixed(7)).join(',');
}
function gisExtraBlockReason(p,blockers,entrances){
  // Already agreed Radar Fox additions, independent of source transport/selection.
  for(const b of blockers)if(b.tags?.building&&b.tags.building!=='no'){
    for(let i=1;i<b.geometry.length;i++)if(pointSegmentDistanceM(p,b.geometry[i-1],b.geometry[i])<GIS_RULES.buildingBuffer)return 'NEAR_BUILDING';
  }
  if(entrances.some(e=>geoDistance(p,e)<GIS_RULES.entranceHard))return 'NEAR_ENTRANCE';
  return null;
}
const WALKABLE_TYPES=new Set(['footway','path','pedestrian','living_street','track','steps']);

const TYPE_SCORE={
  footway:100,
  pedestrian:98,
  path:94,
  living_street:82,
  track:78,
  steps:68
};

const REASON={
  footway:'WALKABLE_FOOTWAY',
  pedestrian:'PEDESTRIAN_AREA_OR_WAY',
  path:'WALKABLE_PATH',
  living_street:'LIVING_STREET',
  track:'WALKABLE_TRACK',
  steps:'WALKABLE_STEPS'
};

function isPrivate(tags={}){
  const access=String(tags.access||'').toLowerCase();
  const foot=String(tags.foot||'').toLowerCase();
  return ['private','no','customers','permit'].includes(access)||['private','no'].includes(foot);
}

function isWalkableWay(el){
  if(el?.type!=='way'||!Array.isArray(el.geometry)||el.geometry.length<2)return false;
  const h=String(el.tags?.highway||'').toLowerCase();
  if(!WALKABLE_TYPES.has(h))return false;
  if(isPrivate(el.tags))return false;
  if(h==='track'&&String(el.tags?.access||'').toLowerCase()==='agricultural')return false;
  return true;
}

function isBlockerPolygon(el){
  if(el?.type!=='way'||!Array.isArray(el.geometry)||el.geometry.length<3)return false;
  const t=el.tags||{};
  if(t.building)return true;
  if(t.natural==='water'||t.water||t.waterway==='riverbank')return true;
  if(['reservoir','industrial','military'].includes(t.landuse))return true;
  if(t.military)return true;
  if(['private','no'].includes(String(t.access||'').toLowerCase()))return true;
  return false;
}

function isRailway(el){
  return el?.type==='way'&&Array.isArray(el.geometry)&&el.geometry.length>=2&&Boolean(el.tags?.railway);
}

function pointInPolygon(p,geom){
  let inside=false;
  for(let i=0,j=geom.length-1;i<geom.length;j=i++){
    const a=geom[i],b=geom[j];
    const xi=a.lon,yi=a.lat,xj=b.lon,yj=b.lat;
    const intersect=((yi>p.lat)!=(yj>p.lat))&&
      (p.lon<(xj-xi)*(p.lat-yi)/((yj-yi)||1e-12)+xi);
    if(intersect)inside=!inside;
  }
  return inside;
}

function pointSegmentDistanceM(p,a,b){
  const A=gisLocal(p,a),B=gisLocal(p,b);
  const vx=B.x-A.x,vy=B.y-A.y;
  const wx=-A.x,wy=-A.y;
  const vv=vx*vx+vy*vy;
  let t=vv?((wx*vx+wy*vy)/vv):0;
  t=Math.max(0,Math.min(1,t));
  const x=A.x+vx*t,y=A.y+vy*t;
  return Math.hypot(x,y);
}

function nearRailway(p,railways,limitM=12){
  for(const way of railways){
    const g=way.geometry;
    for(let i=1;i<g.length;i++){
      if(pointSegmentDistanceM(p,g[i-1],g[i])<limitM)return true;
    }
  }
  return false;
}

function blockerReason(p,blockers,railways){
  for(const b of blockers){
    if(pointInPolygon(p,b.geometry)){
      const t=b.tags||{};
      if(t.building)return'INSIDE_BUILDING';
      if(t.natural==='water'||t.water||t.waterway==='riverbank'||t.landuse==='reservoir')return'INSIDE_WATER';
      if(t.landuse==='industrial')return'INSIDE_INDUSTRIAL';
      if(t.landuse==='military'||t.military)return'INSIDE_MILITARY';
      if(['private','no'].includes(String(t.access||'').toLowerCase()))return'INSIDE_PRIVATE_ACCESS';
      return'INSIDE_BLOCKED_AREA';
    }
  }
  if(nearRailway(p,railways))return'NEAR_RAILWAY';
  return null;
}

function addCandidate(out,seen,shelter,way,p,index,rejected,blockers,railways,scenario,entrances,bounds){
  if(bounds&&(p.lat<bounds.bottom||p.lat>bounds.top||p.lon<bounds.left||p.lon>bounds.right)){rejected.OUTSIDE_LOADED_AREA=(rejected.OUTSIDE_LOADED_AREA||0)+1;return;}
  const d=geoDistance(shelter,p);
  if(d<scenario.inner){rejected.TOO_CLOSE=(rejected.TOO_CLOSE||0)+1;return}
  if(d>scenario.outer){rejected.TOO_FAR=(rejected.TOO_FAR||0)+1;return}

  const blocked=blockerReason(p,blockers,railways)||gisExtraBlockReason(p,blockers,entrances);
  if(blocked){rejected[blocked]=(rejected[blocked]||0)+1;return}

  const key=`${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;
  if(seen.has(key)){rejected.DUPLICATE=(rejected.DUPLICATE||0)+1;return}
  seen.add(key);

  const highway=way.tags?.highway||'unknown';
  const base=TYPE_SCORE[highway]??50;
  const surface=way.tags?.surface||null;
  const named=Boolean(way.tags?.name);
  const qualityBonus=(surface?3:0)+(named?2:0);

  out.push({
    lat:p.lat,
    lon:p.lon,
    distanceFromShelterM:d,
    baseScore:base+qualityBonus,
    reason:REASON[highway]||'WALKABLE_WAY',
    osm:{
      type:'way',
      id:way.id,
      highway,
      name:way.tags?.name||null,
      surface,
      access:way.tags?.access||null,
      foot:way.tags?.foot||null
    },
    sourceIndex:index
  });
}

function sampleWayCandidates(way){
  const g=way.geometry;
  const pts=[];
  for(let i=0;i<g.length;i++){
    pts.push(g[i]);
    if(i>0){
      const a=g[i-1],b=g[i];
      const seg=geoDistance(a,b);
      if(seg>=35){
        const steps=Math.min(4,Math.floor(seg/35));
        for(let s=1;s<=steps;s++){
          const f=s/(steps+1);
          pts.push({lat:a.lat+(b.lat-a.lat)*f,lon:a.lon+(b.lon-a.lon)*f});
        }
      }
    }
  }
  return pts;
}

function chooseEntities(candidates,scenario){
  const selected=[];
  const targets=scenario.foxes.map((_,i)=>scenario.inner+(scenario.outer-scenario.inner)*(i+1)/(scenario.foxes.length+1));

  for(const target of targets){
    let best=null;
    for(const c of candidates){
      if(selected.some(s=>geoDistance(s,c)<(scenario.minimumDistance??5)))continue;
      const targetPenalty=Math.abs(c.distanceFromShelterM-target)/4;
      const score=c.baseScore-targetPenalty;
      if(!best||score>best.score)best={candidate:c,score};
    }
    if(best){
      const c=best.candidate;
      selected.push({...c,score:Math.round(best.score*10)/10});
    }
  }

  if(selected.length<scenario.foxes.length){
    const remaining=[...candidates]
      .sort((a,b)=>b.baseScore-a.baseScore||a.distanceFromShelterM-b.distanceFromShelterM);
    for(const c of remaining){
      if(selected.length>=scenario.foxes.length)break;
      if(selected.some(s=>geoDistance(s,c)<(scenario.minimumDistance??5)))continue;
      selected.push({...c,score:c.baseScore});
    }
  }
  return selected;
}

function reconstructGeometry(data){
  const elements=Array.isArray(data?.elements)?data.elements:[];
  const nodes=new Map();
  let nodeCount=0,wayCount=0,relationCount=0,brokenWays=0;

  for(const el of elements){
    if(el?.type==='node'&&Number.isFinite(el.lat)&&Number.isFinite(el.lon)){
      nodes.set(el.id,{lat:el.lat,lon:el.lon});
      nodeCount++;
    }else if(el?.type==='way'){
      wayCount++;
    }else if(el?.type==='relation'){
      relationCount++;
    }
  }

  const normalized=[];
  for(const el of elements){
    if(el?.type!=='way')continue;
    const geometry=[];
    for(const id of el.nodes||[]){
      const p=nodes.get(id);
      if(p)geometry.push(p);
    }
    if(geometry.length<2||geometry.length!==(el.nodes||[]).length){
      brokenWays++;
      continue;
    }
    normalized.push({...el,geometry});
  }

  return{
    elements:normalized,
    sourceStats:{
      rawElementCount:elements.length,
      nodeCount,
      wayCount,
      relationCount,
      normalizedWayCount:normalized.length,
      brokenWays
    }
  };
}


const GIS_WALKABLE=TYPE_SCORE;
function buildGisCandidatePool(elements,center,scenario,extraPoints=null,bounds=null){
  if(!Array.isArray(elements)||elements.length>GIS_RULES.maxElements)throw Error(rfText("s410","OSM: превышен объём элементов."));
  const normalized=reconstructGeometry({elements}),ways=normalized.elements;
  const paths=ways.filter(isWalkableWay),blockers=ways.filter(isBlockerPolygon),railways=ways.filter(isRailway);
  const entrances=elements.filter(e=>e.type==='node'&&gisCoordinate(e)&&e.tags?.entrance&&e.tags.entrance!=='no');
  const rejected={},raw=[],seen=new Set();
  for(const [index,way] of paths.entries()){
    const path={id:way.id,t:way.tags||{},points:way.geometry};
    for(const point of extraPoints?extraPoints(path):sampleWayCandidates(way)){
      addCandidate(raw,seen,center,way,point,index,rejected,blockers,railways,scenario,entrances,bounds);
      if(raw.length>50000)throw Error(rfText("s411","OSM: слишком много кандидатов."));
    }
  }
  const candidates=raw.map(c=>{
    let entrancePenalty=0;
    for(const e of entrances){const d=geoDistance(c,e);if(d<GIS_RULES.entranceSoft)entrancePenalty=Math.max(entrancePenalty,30*(GIS_RULES.entranceSoft-d)/(GIS_RULES.entranceSoft-GIS_RULES.entranceHard));}
    return {lat:c.lat,lon:c.lon,osmWayId:c.osm.id,highway:c.osm.highway,surface:c.osm.surface,
      gisScore:c.baseScore-entrancePenalty,distanceFromStart:c.distanceFromShelterM,entrancePenalty,reason:c.reason};
  });
  return {candidates,summary:{...normalized.sourceStats,walkableWayCount:paths.length,blockerCount:blockers.length,
    railwayWayCount:railways.length,entranceCount:entrances.length,candidateCount:candidates.length,selectedCount:0,rejected,
    limitations:['OSM_RELATION_MULTIPOLYGONS_NOT_FILTERED_IN_B0009','MAP_API_IS_TEST_ONLY_NOT_FOR_BULK_DOWNLOADS']}};
}
function gisSeedRandom(seed){
  let state=seed>>>0;
  return ()=>{state=(state+0x6D2B79F5)>>>0;let n=state;n=Math.imul(n^(n>>>15),n|1);n^=n+Math.imul(n^(n>>>7),n|61);return ((n^(n>>>14))>>>0)/4294967296;};
}
const GIS_SELECTION_DEFAULTS={"schemaVersion": 1, "revision": "gis-1", "selection": {"noveltyScaleMeters": 400, "noveltyWeight": 65, "comfortWeight": 35, "familiarWeight": 15, "randomness": 8, "layoutAttempts": 12}, "comfort": {"footway": 85, "pedestrian": 95, "path": 50, "living_street": 65, "track": 35, "steps": 20, "unknown": 50, "pavedBonus": 5, "roughPenalty": 15}, "memory": {"maxPoints": 1000}};
function gisSelectionConfig(){return globalThis.RadarFoxGisConfig?.snapshot()||structuredClone(GIS_SELECTION_DEFAULTS);}
function gisComfort(c,config){
  const rules=config.comfort;
  let value=rules[c.highway]??rules.unknown;
  if(['asphalt','concrete','paving_stones'].includes(c.surface))value+=rules.pavedBonus;
  if(['dirt','earth','ground','mud','sand','grass','gravel'].includes(c.surface))value-=rules.roughPenalty;
  return Math.max(0,Math.min(100,value));
}
function chooseDiverseEntities(candidates,scenario,seed,history=[],config=gisSelectionConfig()){
  const random=gisSeedRandom(seed),t=((scenario.difficulty?.placementDiversity??50)-1)/99,rules=config.selection;
  const spread=Math.max(0,Math.min(100,scenario.distributionPercent??0))/100;
  const target=Math.sqrt(Math.max(1,scenario.outer**2-scenario.inner**2)/Math.max(1,scenario.foxes.length));
  // Saturating repulsion: separation beyond target gives no bonus towards the perimeter.
  const crowd=(a,b)=>100*spread*Math.max(0,1-geoDistance(a,b)/target)**2;
  const edge=c=>{
    if(!spread||!Number.isFinite(c.distanceFromStart))return 0;
    const r=(c.distanceFromStart-scenario.inner)/Math.max(1,scenario.outer-scenario.inner);
    return 12*spread*Math.max(0,(Math.abs(r-.5)-.4)/.1);
  };
  const previous=history.filter(gisCoordinate);
  const ranked=candidates.map(c=>{
    let distance=null;for(const p of previous){const d=geoDistance(c,p);if(distance===null||d<distance)distance=d;}
    const novelty=distance===null?0:distance/(distance+rules.noveltyScaleMeters);
    const comfort=gisComfort(c,config),pathPreference=((1-t)*comfort+t*(100-comfort))/100;
    // Entrance penalties always remain penalties; they never become adventure bonuses.
    const utility=rules.comfortWeight*pathPreference+rules.noveltyWeight*t*novelty+
      (distance===null?0:rules.familiarWeight*(1-t)*(1-novelty))-(c.entrancePenalty||0);
    return {...c,historyDistance:distance,comfortScore:comfort,noveltyScore:novelty,score:utility-edge(c)};
  });
  let best=[],bestScore=-Infinity;
  for(let attempt=0;attempt<rules.layoutAttempts;attempt++){
    // Seeded noise explores alternatives; evaluate complete layouts, not the first feasible one.
    const ordered=ranked.map(c=>({c,key:c.score+rules.randomness*random()})).sort((a,b)=>b.key-a.key);
    const selected=[];
    if(!spread){
      for(const {c} of ordered){if(selected.every(s=>geoDistance(s,c)>=(scenario.minimumDistance??5)))selected.push(c);if(selected.length===scenario.foxes.length)break;}
    }else{
      while(selected.length<scenario.foxes.length){
        let bestCandidate=null,value=-Infinity;
        for(const item of ordered){
          if(selected.includes(item.c)||selected.some(s=>geoDistance(s,item.c)<(scenario.minimumDistance??5)))continue;
          const utility=item.key-selected.reduce((sum,s)=>sum+crowd(s,item.c),0);
          if(utility>value){value=utility;bestCandidate=item.c;}
        }
        if(!bestCandidate)break;selected.push(bestCandidate);
      }
    }
    const score=selected.reduce((sum,c,i)=>sum+c.score-selected.slice(0,i).reduce((penalty,s)=>penalty+crowd(s,c),0),0);
    if(selected.length>best.length||(selected.length===best.length&&score>bestScore)){best=selected;bestScore=score;}
  }
  // Preserve feasible layouts in tight geometry; this fallback never relaxes safety or spacing.
  if(best.length<scenario.foxes.length){const fallback=chooseEntities(ranked.map(c=>({...c,baseScore:c.score})),scenario);if(fallback.length>best.length)best=fallback;}
  return best;
}

function selectGisFoxes(pool,scenario,seed,history=[],config=gisSelectionConfig()){
  const selected=chooseDiverseEntities(pool.candidates.map(p=>({...p,baseScore:p.gisScore,distanceFromShelterM:p.distanceFromStart})),scenario,seed,history,config);
  pool.summary.selectedCount=selected.length;
  pool.summary.distribution={percent:scenario.distributionPercent??null,mode:scenario.distributionPercent===undefined?'legacy':'soft',nearestMeters:selected.length>1?Math.min(...selected.flatMap((p,i)=>selected.slice(i+1).map(q=>geoDistance(p,q)))):null};
  pool.summary.diversity={strength:scenario.difficulty?.placementDiversity??50,avoidRadiusMeters:50,historyPointCount:history.length,config,neighborhoodScaleMeters:config.selection.noveltyScaleMeters,repeatedRegions:selected.filter(p=>p.historyDistance!==null&&p.historyDistance<config.selection.noveltyScaleMeters).length,comfortScores:selected.map(p=>p.comfortScore),historyDistances:selected.map(p=>p.historyDistance),limitedNovelty:history.length>0&&selected.some(p=>p.historyDistance<config.selection.noveltyScaleMeters),repeatedNeighborhoods:selected.filter(p=>p.historyDistance!==null&&p.historyDistance<50).length};
  if(selected.length!==scenario.foxes.length)throw Object.assign(Error(rfText("s412","OSM: удалось подобрать {0} из {1} лис. Уменьшите количество или расстояние между лисами.",selected.length,scenario.foxes.length)),{gisSummary:pool.summary});
  return selected.map((p,i)=>({id:scenario.foxes[i].id,lat:p.lat,lon:p.lon,placement:{source:'OSM',osmWayId:p.osmWayId,
    highway:p.highway,surface:p.surface,gisScore:p.gisScore,gameScore:p.score,comfortScore:p.comfortScore,noveltyScore:p.noveltyScore,historyDistance:p.historyDistance,entrancePenalty:p.entrancePenalty,
    distanceFromStart:p.distanceFromStart,distanceFromOtherFoxes:selected.length>1?Math.min(...selected.filter(q=>q!==p).map(q=>geoDistance(p,q))):null,
    reason:p.reason,rulesVersion:GIS_RULES.version}}));
}
// Conservative outer-circle envelope; candidate filters still check the exact annulus.
function gisZoneEnvelope(center,outer){
  const angle=outer/6371000,rad=Math.PI/180;
  const dy=angle/rad,dx=Math.asin(Math.min(1,Math.sin(angle)/Math.cos(center.lat*rad)))/rad;
  return {left:center.lon-dx,right:center.lon+dx,bottom:center.lat-dy,top:center.lat+dy};
}
function gisCacheAssessment(data,center,outer){
  const fail=reason=>({usable:false,reason});
  if(!data)return fail('missing');
  if(data.rulesVersion!==GIS_RULES.version)return fail('rules-version');
  if(data.provider&&data.provider!==GIS_PROVIDER)return fail('provider');
  if(!gisCoordinate(data.center)||!Array.isArray(data.elements)||data.elements.length>GIS_RULES.maxElements||data.queryRadius!==GIS_RULES.queryRadius)return fail('invalid-record');
  if(!Number.isFinite(data.savedAt)||Date.now()<data.savedAt)return fail('invalid-date');
  if(Date.now()-data.savedAt>GIS_RULES.cacheMs)return fail('expired');
  const b=data.bounds;
  if(!b||!['left','right','bottom','top'].every(k=>Number.isFinite(b[k]))||b.left>=b.right||b.bottom>=b.top)return fail('invalid-bounds');
  let expected;try{
    const [left,bottom,right,top]=gisQuery(data.center,data.queryRadius).split('bbox=')[1].split(',').map(Number);
    const dy=25/111320,dx=25/(111320*Math.max(.2,Math.cos(data.center.lat*Math.PI/180)));
    expected={left:left+dx,right:right-dx,bottom:bottom+dy,top:top-dy};
  }catch{return fail('invalid-bounds');}
  // Never trust a cache rectangle larger than the originally guarded map extent.
  if(b.left<expected.left-1e-8||b.right>expected.right+1e-8||b.bottom<expected.bottom-1e-8||b.top>expected.top+1e-8)return fail('invalid-bounds');
  const zone=gisZoneEnvelope(center,outer);
  if(zone.right<b.left||zone.left>b.right||zone.top<b.bottom||zone.bottom>b.top)return fail('no-overlap');
  return {usable:true,reason:'overlap',centerShiftMeters:geoDistance(center,data.center),
    coverage:zone.left>=b.left&&zone.right<=b.right&&zone.bottom>=b.bottom&&zone.top<=b.top?'full':'partial'};
}
class GisService {
  constructor(core){this.core=core;this.busy=false;}
  event(type,data){this.core.diagnostics?.record('gis.'+type,data);}
  async changeBudget(change){
    const db=this.core.storage.db;if(!db)throw Error(rfText("s413","Хранилище GIS недоступно."));
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('sessions','readwrite'),store=tx.objectStore('sessions'),req=store.get('gis-network-budget');let result,error;
      req.onsuccess=()=>{try{result=change(req.result||{id:'gis-network-budget',attempts:[],lastAttempt:0,blockedUntil:0});store.put(result);}catch(e){error=e;tx.abort();}};
      tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(error||tx.error);tx.onabort=()=>reject(error||tx.error||Error(rfText("s414","Запись GIS отменена.")));
    });
  }
  async reserve(){
    const now=Date.now();return this.changeBudget(b=>{
      b.attempts=(b.attempts||[]).filter(t=>now-t<86400000);
      if((b.blockedProvider===GIS_PROVIDER&&now<b.blockedUntil)||now-b.lastAttempt<GIS_RULES.requestGapMs||b.attempts.length>=GIS_RULES.dailyRequests){
        const until=Math.max(b.blockedProvider===GIS_PROVIDER?b.blockedUntil||0:0,b.lastAttempt+GIS_RULES.requestGapMs,b.attempts.length>=GIS_RULES.dailyRequests?b.attempts[0]+86400000:0);
        const reasons=[];
        if(b.blockedProvider===GIS_PROVIDER&&now<b.blockedUntil)reasons.push('cooldown');
        if(now-b.lastAttempt<GIS_RULES.requestGapMs)reasons.push('request-interval');
        if(b.attempts.length>=GIS_RULES.dailyRequests)reasons.push('daily-limit');
        const budget={reasons,nextAllowedAt:until,attemptCount:b.attempts.length,lastFailure:b.blockedProvider===GIS_PROVIDER?b.lastFailure||null:null};
        this.event('request-blocked',budget);
        const labels={'cooldown':rfText('gisCooldown','ожидание после ошибки'),'request-interval':rfText('gisInterval','интервал между запросами'),'daily-limit':rfText('gisDaily','суточный лимит')};
        const error=Error(rfText("s415","OSM: следующий запрос возможен после {0}.",new Date(until).toLocaleString(rfLocale()))+' '+rfText('gisBlockedReason','Причина: {0}.',reasons.map(k=>labels[k]).join(', ')));
        error.gisBudget=budget;throw error;
      }
      b.lastAttempt=now;b.attempts.push(now);return b;
    });
  }
  async readResponse(response,controller){
    if(Number(response.headers.get('Content-Length'))>GIS_RULES.maxBytes)throw Error(rfText("s416","OSM: ответ больше 5 МБ."));
    if(!response.body?.getReader)throw Error(rfText("s417","Браузер не поддерживает ограниченную загрузку GIS."));
    const reader=response.body.getReader(),decoder=new TextDecoder();let bytes=0,text='';
    try{
      for(;;){const part=await reader.read();if(part.done)break;bytes+=part.value.byteLength;
        if(bytes>GIS_RULES.maxBytes){controller.abort();throw Error(rfText("s416","OSM: ответ больше 5 МБ."));}text+=decoder.decode(part.value,{stream:true});}
      text+=decoder.decode();return {text,bytes};
    }finally{reader.releaseLock();}
  }
  async load(center,outer,signal,cacheId='gis-cache',skipCache=false){
    if(outer>GIS_RULES.maxOuter||Math.abs(center.lat)>85)throw Error(rfText("s418","GIS: внешний радиус не более 1500 м; полярные области пока не поддерживаются."));
    const cached=await this.core.scenarios.db('sessions','readonly',s=>s.get(cacheId));
    const assessment=gisCacheAssessment(cached,center,outer);
    if(!skipCache&&assessment.usable&&assessment.centerShiftMeters<=GIS_RULES.cacheCenterShift){
      this.event('cache-hit',{savedAt:cached.savedAt,elementCount:cached.elements.length,center:cached.center,...assessment});
      return {...cached,transport:'cache'};
    }
    if(signal?.aborted)throw Error(rfText("s419","Загрузка GIS отменена."));
    if(this.busy)throw Error(rfText("s420","Запрос GIS уже выполняется."));this.busy=true;
    const controller=new AbortController(),abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});
    let timer=null,status=null,attempted=false,retryAt=0,reservedAt=0;
    try{
      if(gisDeviceOffline())throw gisOfflineError();
      reservedAt=(await this.reserve()).lastAttempt;attempted=true;
      const radius=GIS_RULES.queryRadius,query=gisQuery(center,radius);this.event('query-started',{provider:GIS_PROVIDER,transport:'OSM_DIRECT_JSON',endpoint:GIS_ENDPOINT,center,radius,query});
      timer=setTimeout(()=>controller.abort(),GIS_RULES.timeoutMs);
      const response=await fetch(query,{method:'GET',headers:{'Accept':'application/json'},cache:'no-store',signal:controller.signal,credentials:'omit'});
      status=response.status;
      if(!response.ok){
        const retry=response.headers.get('Retry-After');if(retry)retryAt=/^\d+$/.test(retry)?Date.now()+Number(retry)*1000:Date.parse(retry)||0;
        if(response.body)await response.body.cancel();
        throw Error(rfText("s421","OSM HTTP {0}. Данные не загружены.",status));
      }
      const {text,bytes}=await this.readResponse(response,controller),data=JSON.parse(text);
      if(data.remark||!Array.isArray(data.elements)||data.elements.length>GIS_RULES.maxElements)throw Error(rfText("s422","OSM: неполный ответ или превышен объём данных."));
      const [left,bottom,right,top]=query.split('bbox=')[1].split(',').map(Number);
      const dLat=25/111320,dLon=25/(111320*Math.max(.2,Math.cos(center.lat*Math.PI/180)));
      const bounds={left:left+dLon,bottom:bottom+dLat,right:right-dLon,top:top-dLat};
      const record={id:cacheId,rulesVersion:GIS_RULES.version,savedAt:Date.now(),center:{lat:center.lat,lon:center.lon},
        queryRadius:radius,bounds,elements:data.elements,bytes,provider:GIS_PROVIDER,endpoint:GIS_ENDPOINT,osmTimestamp:data.osm3s?.timestamp_osm_base||null};
      await this.core.scenarios.db('sessions','readwrite',s=>s.put(record));
      this.event('query-completed',{status,bytes,elementCount:data.elements.length,osmTimestamp:record.osmTimestamp});return {...record,transport:'OSM_DIRECT_JSON'};
    }catch(error){
      const noResponse=attempted&&status===null&&!controller.signal.aborted,offlineNow=noResponse&&gisDeviceOffline(),userCancel=Boolean(signal?.aborted);
      if(attempted)try{await this.changeBudget(b=>{
        if(offlineNow)return gisRefundAttempt(b,reservedAt);
        if(userCancel)return b;
        b.blockedUntil=Math.max(b.blockedProvider===GIS_PROVIDER?b.blockedUntil||0:0,retryAt,Date.now()+([429,406].includes(status)?86400000:3600000));b.blockedProvider=GIS_PROVIDER;b.lastFailure={at:Date.now(),status,message:String(error.message||'').slice(0,500),aborted:controller.signal.aborted};return b;});}catch(e){this.event('budget-save-failed',{message:e.message});}
      if(offlineNow){this.event('query-failed',{status,message:error.message,offline:true,attempted,refunded:true});throw gisOfflineError();}
      this.event('query-failed',{status,message:error.message,aborted:controller.signal.aborted,attempted,budget:error.gisBudget||null});
      throw Error(controller.signal.aborted&&error.name==='AbortError'?rfText("s423","OSM: загрузка отменена или истекло время ожидания. Автоматических повторов нет."):error.message);
    }finally{controller.abort();clearTimeout(timer);signal?.removeEventListener('abort',abort);this.busy=false;}
  }
  async relocate(record,id,random=Math.random,signal){
    const fresh=d=>d?.rulesVersion===GIS_RULES.version&&gisCoordinate(d.center)&&Array.isArray(d.elements)&&d.elements.length<=GIS_RULES.maxElements&&d.bounds&&Date.now()>=d.savedAt&&Date.now()-d.savedAt<=GIS_RULES.cacheMs;
    const primary=await this.core.scenarios.db('sessions','readonly',s=>s.get('gis-cache'));
    const from=record.positions.find(p=>p.id===id);if(!from)return null;
    const pages=[];
    if(gisCacheAssessment(primary,record.center,record.scenario.outer).usable)pages.push(primary);
    // Fixed overlapping tiles cover the whole game square, including the outer annulus.
    // Each tile remains the original bounded request size and shares one persistent request budget.
    const tiles=[],n=Math.ceil(record.scenario.outer/900);
    for(let y=-n;y<=n;y++)for(let x=-n;x<=n;x++){
      if(Math.hypot(Math.max(0,Math.abs(x)*900-500),Math.max(0,Math.abs(y)*900-500))>record.scenario.outer)continue;
      const center=geoDestination(record.center,Math.hypot(x,y)*900,Math.atan2(x,y)*180/Math.PI);
      const cacheId=`gis-tile:${record.center.lat.toFixed(5)}:${record.center.lon.toFixed(5)}:${x}:${y}`;
      tiles.push({center,cacheId});
    }
    tiles.sort((a,b)=>geoDistance(a.center,from)-geoDistance(b.center,from));
    const missing=[];
    for(const tile of tiles){
      if(signal?.aborted)throw Error(rfText("s424","Поиск переноса отменён."));
      if(pages.some(d=>geoDistance(d.center,tile.center)<=GIS_RULES.cacheCenterShift))continue;
      const d=await this.core.scenarios.db('sessions','readonly',s=>s.get(tile.cacheId));
      if(fresh(d))pages.push(d);else missing.push(tile);
    }
    const candidates=[];
    const addPage=data=>{
      const pool=buildGisCandidatePool(data.elements,record.center,record.scenario,null,data.bounds);
      candidates.push(...pool.candidates.map(p=>({id,lat:p.lat,lon:p.lon,placement:{source:'OSM',osmWayId:p.osmWayId,
        highway:p.highway,surface:p.surface,gisScore:p.gisScore,entrancePenalty:p.entrancePenalty,
        distanceFromStart:p.distanceFromStart,reason:'relocation-on-walkable-path',rulesVersion:GIS_RULES.version}})));
      this.event('relocation-candidates',{foxId:id,summary:pool.summary,coverage:data.bounds});
    };
    for(const page of pages)addPage(page);
    let choice=relocationChoice(record,id,candidates,random);
    if(choice){this.event('relocation-selected',{foxId:id,stage:choice.relocationStage,loadedPages:pages.length,distanceMeters:geoDistance(from,choice)});return choice;}
    // No viable point in available coverage: acquire at most one missing tile per user request.
    // A subsequent click can continue coverage without bypassing cooldown or daily limits.
    if(missing.length){
      const tile=missing[0];this.event('relocation-coverage-needed',{foxId:id,missingTiles:missing.length,center:tile.center});
      let data;
      try{data=await this.load(tile.center,record.scenario.outer,signal,tile.cacheId);}
      catch(error){throw Error(rfText("s425","Перенос: не хватает карты игровой зоны. {0} Лиса осталась на месте. Повторите поиск после восстановления доступа.",error.message));}
      if(signal?.aborted)throw Error(rfText("s424","Поиск переноса отменён."));
      addPage(data);choice=relocationChoice(record,id,candidates,random);
      if(choice){this.event('relocation-selected',{foxId:id,stage:3,loadedPages:pages.length+1,distanceMeters:geoDistance(from,choice)});return {...choice,relocationStage:3};}
      throw Error(rfText("s426","В проверенных участках нет нового доступного места. Остальная карта ещё не загружена. Лиса осталась на месте; повторите поиск позже с учётом лимита OSM."));
    }
    throw Error(rfText("s427","Проверена доступная карта всей зоны: нового места на разрешённых путях не найдено. Лиса осталась на месте."));
  }
  async place(center,scenario,seed,signal){
    if(scenario.outer>GIS_RULES.maxOuter||!gisCoordinate(center)||Math.abs(center.lat)>85)throw Error(rfText('s418','GIS: внешний радиус не более 1500 м; полярные области пока не поддерживаются.'));
    const checkAbort=()=>{if(signal?.aborted)throw Error(rfText('s184','Подготовка GIS отменена.'));};checkAbort();
    const history=this.core.gisMemory?await this.core.gisMemory.positions():await this.core.gameHistory?.previousPositions()||[];checkAbort();
    const config=gisSelectionConfig();
    const select=data=>{
      checkAbort();const pool=buildGisCandidatePool(data.elements,center,scenario,null,data.bounds);
      try{
        const positions=selectGisFoxes(pool,scenario,seed,history,config);
        const assessment=gisCacheAssessment(data,center,scenario.outer);
        const gis={rulesVersion:GIS_RULES.version,provider:data.provider,endpoint:data.endpoint,transport:data.transport,
          savedAt:data.savedAt,osmTimestamp:data.osmTimestamp,queryRadius:data.queryRadius,bounds:data.bounds,summary:pool.summary,
          coverage:{status:assessment.coverage||'partial',centerShiftMeters:geoDistance(center,data.center),basis:'guarded-map-bounds'},
          selectionConfig:config,diversity:{strength:scenario.difficulty?.placementDiversity??50,historyPointCount:history.length},noise:gisNoiseSources(data.elements)};
        this.event('selection-completed',{...gis,positions});return {positions,gis};
      }catch(error){this.event('selection-failed',{message:error.message,summary:error.gisSummary||pool.summary,transport:data.transport});throw error;}
    };
    const cached=await this.core.scenarios.db('sessions','readonly',s=>s.get('gis-cache'));checkAbort();
    const assessment=gisCacheAssessment(cached,center,scenario.outer);
    this.event('cache-assessed',{...assessment,savedAt:cached?.savedAt??null,elementCount:cached?.elements?.length??0});
    if(assessment.usable){
      let result;
      try{result=select({...cached,transport:'cache'});}
      catch(error){
        checkAbort();this.event('cache-insufficient',{message:error.message,summary:error.gisSummary||null,centerShiftMeters:assessment.centerShiftMeters});
        // The same local map was already tried. Do not request it again just because selection failed.
        if(assessment.centerShiftMeters<=GIS_RULES.cacheCenterShift)throw error;
      }
      if(result){this.event('cache-hit',{savedAt:cached.savedAt,elementCount:cached.elements.length,center:cached.center,...assessment});return result;}
    }
    let data;
    try{data=await this.load(center,scenario.outer,signal,'gis-cache',true);}
    catch(error){
      checkAbort();
      throw Error(rfText('gisNoUsableCache','В сохранённой карте недостаточно пригодных данных для этого сценария.')+' '+error.message);
    }
    checkAbort();return select(data);
  }
  async cachedNoise(center){
    const data=await this.core.scenarios.db('sessions','readonly',s=>s.get('gis-cache'));
    if(!data||!gisCoordinate(data.center)||!Array.isArray(data.elements)||data.rulesVersion!==GIS_RULES.version||
      Date.now()<data.savedAt||Date.now()-data.savedAt>GIS_RULES.cacheMs||geoDistance(center,data.center)>GIS_RULES.cacheCenterShift)return null;
    return {...gisNoiseSources(data.elements),savedAt:data.savedAt,bounds:data.bounds,transport:'cache'};
  }
}
