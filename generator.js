// XWSG procedural map generator — no external dependencies.
function randomMap(config, pools) {
  const c=JSON.parse(JSON.stringify(config)), n=c.count, k=c.groups;
  if(!Number.isInteger(n)||n<8||n>120||!Number.isInteger(k)||k<2||k>Math.min(12,Math.floor(n/2))) throw Error('Escolha 8–120 planetas e pelo menos 2 planetas por setor.');
  if(c.players>n||c.players*c.start>n)throw Error('Não há planetas suficientes para as facções e seus territórios iniciais.');
  if(c.pool==='original'&&n>pools.original.length)throw Error('O catálogo original tem 27 planetas; use o catálogo ampliado para mapas maiores.');
  if(!Number.isInteger(c.seed)||c.seed<0||c.seed>4294967295)throw Error('Semente inválida.');
  if(c.minCost>c.maxCost)throw Error('O custo mínimo não pode superar o máximo.');
  let seed=c.seed>>>0;
  const rng=()=>{seed=(seed+0x6D2B79F5)>>>0;let t=seed;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296};
  const shuffle=a=>{a=[...a];for(let i=a.length-1;i>0;i--){let j=Math.floor(rng()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y), round=x=>Math.round(x*10)/10;
  const counts=Array(k).fill(2);let remain=n-2*k;
  const weights=Array.from({length:k},(_,i)=>Math.max(1,Number(c.groupWeights?.[i])||1));let total=weights.reduce((a,b)=>a+b,0);
  let extras=weights.map(w=>remain*w/total);extras.forEach((v,i)=>counts[i]+=Math.floor(v));let left=n-counts.reduce((a,b)=>a+b,0);[...extras.keys()].sort((a,b)=>(extras[b]%1)-(extras[a]%1)||a-b).slice(0,left).forEach(i=>counts[i]++);
  const selected=shuffle(pools[c.pool]||pools.expanded).slice(0,n);if(selected.length!==n)throw Error('Catálogo insuficiente.');
  const layout=c.layout==='random'?shuffle(['linear','double','radial','ring','clusters','mesh','spiral'])[0]:c.layout;
  const scale=Math.max(1,Math.sqrt(n/28))*c.spread/100;
  const nodes=[],routes=[],groups=[],seen=new Set();let nameIndex=0;
  const edgeKey=(a,b)=>[a,b].sort().join('|');
  const add=(a,b,type='normal',cost=null,lane=null)=>{if(a===b)return false;const key=edgeKey(a,b);if(seen.has(key)){if(lane){let r=routes.find(r=>edgeKey(r.a,r.b)===key);if(r.type!=='wormhole'){r.lane=lane;r.cost=cost??c.highCost}}return false;}seen.add(key);routes.push({a,b,cost:cost??(c.minCost+Math.floor(rng()*(c.maxCost-c.minCost+1))),type,...(lane?{lane}:{})});return true};
  const lookup=id=>nodes.find(a=>a.id===id);
  const center=(i)=>{let angle=-Math.PI/2+i*2*Math.PI/k;
    if(['linear','double'].includes(layout))return [140+i*260,420];
    if(layout==='mesh'){let cols=Math.ceil(Math.sqrt(k));return [160+(i%cols)*340,160+Math.floor(i/cols)*340]}
    if(layout==='clusters')return [850+650*Math.cos(angle),650+510*Math.sin(angle)];
    if(layout==='spiral'){let a=i*2.2,r=100+i*43;return [650+r*Math.cos(a),570+r*Math.sin(a)]}
    if(layout==='radial'&&i===0)return [650,500];
    if(layout==='radial')angle=-Math.PI/2+(i-1)*2*Math.PI/(k-1);
    return [650+420*Math.cos(angle),500+350*Math.sin(angle)]};
  for(let i=0;i<k;i++){
    let [x,y]=center(i),group=[];const count=counts[i];
    for(let j=0;j<count;j++){
      let dx=0,dy=0;
      if(layout==='double'&&j<2){dy=j===0?-65:65;}
      else if(j>0){let h=layout==='double'?j-2:j-1, side=h%2===0?-1:1, row=Math.floor(h/2);
        if(['linear','double'].includes(layout)){dx=((row%3)-1)*69+(rng()-.5)*12;dy=side*(layout==='double'?155:105)+side*Math.floor(row/3)*83+(rng()-.5)*12;}
        else{let angle=(j-1)*2*Math.PI/(count-1)+i*.28;let radius=Math.max(85, count*12);dx=Math.cos(angle)*radius;dy=Math.sin(angle)*radius;}}
      let name=selected[nameIndex++];let id='p'+nameIndex;
      let p={id,name,x:round((x+dx)*scale),y:round((y+dy)*scale),type:'planet',region:'Setor '+(i+1),owner:'neutral',value:c.economy==='equal'?1:1+Math.floor(rng()*5),note:''};
      nodes.push(p);group.push(p);
    }
    groups.push(group);
    // A local cycle avoids dead ends; links from its hub create short routes.
    for(let j=0;j<group.length;j++)add(group[j].id,group[(j+1)%group.length].id);
    const prob=(c.groupDensity?.[i]??c.density)/100;
    const candidates=[];for(let a=0;a<group.length;a++)for(let b=a+1;b<group.length;b++)if(!seen.has(edgeKey(group[a].id,group[b].id)))candidates.push([group[a],group[b]]);
    candidates.sort((a,b)=>dist(...a)-dist(...b));let max=Math.min(candidates.length,Math.round(prob*group.length*1.2));for(let [a,b] of candidates.slice(0,max))add(a.id,b.id);
  }
  const hub=i=>groups[i][0].id, side=i=>groups[i][1].id;
  const majorCount=layout==='double'?2:c.highways;
  // The spine is continuous; the secondary rail may be a highway or a local bypass.
  for(let i=0;i<k-1;i++){add(hub(i),hub(i+1),'normal',majorCount?c.highCost:layout==='clusters'?c.maxCost:null,majorCount?'Highway 1':null);if(layout==='double'||c.flanks>0&&rng()<c.flanks/100)add(side(i),side(i+1),'normal',majorCount===2?c.highCost:null,majorCount===2?'Highway 2':null);}
  if(majorCount===2)for(let i=0;i<k-1;i++)add(side(i),side(i+1),'normal',c.highCost,'Highway 2');
  if(!['linear','double'].includes(layout)){add(hub(k-1),hub(0));if(layout==='radial')for(let i=2;i<k;i++)add(hub(0),hub(i));}
  // Cross-sector alternatives: only local / neighboring sectors, unless wormholes are explicitly requested.
  for(let i=0;i<k-1;i++)if(rng()<c.flanks/100){let a=groups[i].slice(1),b=groups[i+1].slice(1);let pairs=a.flatMap(x=>b.map(y=>[x,y])).sort((x,y)=>dist(...x)-dist(...y));for(let [x,y] of pairs)if(add(x.id,y.id))break;}
  if(layout==='mesh')for(let i=0;i<k;i++){let j=i+Math.ceil(Math.sqrt(k));if(j<k)add(hub(i),hub(j));}
  // Optional redundant backbone: add one bypass across each articulation until no single node disconnects the conventional graph.
  function componentsWithout(skip){let adj=new Map(nodes.filter(p=>p.id!==skip).map(p=>[p.id,[]]));for(let r of routes)if(r.type!=='wormhole'&&adj.has(r.a)&&adj.has(r.b)){adj.get(r.a).push(r.b);adj.get(r.b).push(r.a)}let un=new Set(adj.keys()),parts=[];while(un.size){let q=[[...un][0]],part=[];while(q.length){let a=q.pop();if(!un.delete(a))continue;part.push(a);q.push(...adj.get(a))}parts.push(part)}return parts;}
  if(c.redundant){for(let p of [...nodes]){let parts=componentsWithout(p.id);while(parts.length>1){let best=null,d=Infinity;for(let a of parts[0])for(let b of parts[1]){let t=dist(lookup(a),lookup(b));if(t<d){d=t;best=[a,b]}}add(...best,'normal',c.maxCost);parts=componentsWithout(p.id);}}}
  // Transit nodes split existing lanes, prioritizing long connectors, never deleting the original reachability.
  let transitTypes=[...Array(c.deep).fill('deep'),...Array(c.asteroid).fill('asteroid'),...Array(c.nebula).fill('nebula'),...Array(c.station).fill('station')];
  if(c.death)transitTypes.push('death');if(n+transitTypes.length>300)throw Error('Limite de 300 nós excedido.');
  const labels={deep:'Espaço profundo',asteroid:'Cinturão de asteroides',nebula:'Nebulosa',station:'Estação',death:'Death Star'};let tc={};
  for(let t of shuffle(transitTypes)){
    let candidates=routes.filter(r=>r.type!=='wormhole').sort((a,b)=>dist(lookup(b.a),lookup(b.b))-dist(lookup(a.a),lookup(a.b)));
    let scored=candidates.map(r=>{let a=lookup(r.a),b=lookup(r.b),x=(a.x+b.x)/2,y=(a.y+b.y)/2;let clearance=Math.min(...nodes.map(n=>Math.hypot(n.x-x,n.y-y)));return {r,clearance}}).filter(x=>x.clearance>=38*scale);let pool=scored.length?scored.map(x=>x.r):candidates;let r=pool[Math.floor(rng()*Math.min(pool.length,Math.max(1,k)))],a=lookup(r.a),b=lookup(r.b),i=nodes.length+1,id='t'+i;let px=(a.x+b.x)/2,py=(a.y+b.y)/2;let dx=b.x-a.x,dy=b.y-a.y,l=Math.hypot(dx,dy)||1;let options=[0,45,-45,80,-80,120,-120].map(o=>({x:px-dy/l*o*scale,y:py+dx/l*o*scale}));let pos=options.find(p=>nodes.every(n=>dist(n,p)>=38*scale))||options.sort((a,b)=>Math.min(...nodes.map(n=>dist(n,b)))-Math.min(...nodes.map(n=>dist(n,a))))[0];
    tc[t]=(tc[t]||0)+1;let p={id,name:labels[t]+(t==='death'?'':' '+tc[t]),type:t==='death'?'station':t,x:round(pos.x),y:round(pos.y),region:'Trânsito',owner:'neutral',value:0,note:t==='death'?'Estação móvel representada como nó de playtest.':''};nodes.push(p);
    routes.splice(routes.indexOf(r),1);seen.delete(edgeKey(r.a,r.b));let risky=t==='nebula'||t==='asteroid';let cost=risky?Math.max(2,r.cost):r.cost;
    // Dividing a 1-turn lane into two legs costs at least 2 turns.
    add(r.a,id,risky?'risky':r.type,Math.max(1,Math.floor(cost/2)),r.lane);add(id,r.b,risky?'risky':r.type,Math.max(1,Math.ceil(cost/2)),r.lane);
  }
  const planets=nodes.filter(p=>p.type==='planet');
  let pairs=[];for(let i=0;i<planets.length;i++)for(let j=i+1;j<planets.length;j++)if(!seen.has(edgeKey(planets[i].id,planets[j].id)))pairs.push([planets[i],planets[j]]);
  pairs.sort((a,b)=>dist(...b)-dist(...a));for(let i=0;i<c.wormholes;i++){if(!pairs.length)throw Error('Não há pares disponíveis para todos os wormholes.');let [a,b]=pairs.splice(Math.floor(rng()*Math.min(pairs.length,Math.max(1,Math.floor(pairs.length/5)))),1)[0];add(a.id,b.id,'wormhole',c.wormCost);}
  // Weighted graph distances for start separation. No wormholes used when evaluating regular-route separation.
  function distances(id, includeWorm=true){let d=new Map(nodes.map(p=>[p.id,Infinity])),un=new Set(d.keys());d.set(id,0);while(un.size){let a=[...un].reduce((x,y)=>d.get(x)<=d.get(y)?x:y);if(!Number.isFinite(d.get(a)))break;un.delete(a);for(let r of routes){if(!includeWorm&&r.type==='wormhole')continue;let b=r.a===a?r.b:r.b===a?r.a:null;if(b&&un.has(b))d.set(b,Math.min(d.get(b),d.get(a)+r.cost));}}return d;}
  let colors=['red','blue','green','yellow','purple','orange','teal','pink'];let factions={neutral:'Neutro'},starts=[];let used=new Set();
  if(c.players){let centroid={x:planets.reduce((s,p)=>s+p.x,0)/n,y:planets.reduce((s,p)=>s+p.y,0)/n};let candidates=c.startMode==='peripheral'?[...planets].sort((a,b)=>dist(b,centroid)-dist(a,centroid)).slice(0,Math.max(c.players,Math.ceil(n*.45))):planets;let first=c.startMode==='random'?shuffle(candidates)[0]:candidates.reduce((a,b)=>a.x<b.x?a:b);let maps=[];
    for(let i=0;i<c.players;i++){let available=candidates.filter(p=>!used.has(p.id));if(!available.length)available=planets.filter(p=>!used.has(p.id));let p=i===0?first:c.startMode==='random'?shuffle(available)[0]:available.reduce((a,b)=>Math.min(...maps.map(m=>m.get(a.id)))>=Math.min(...maps.map(m=>m.get(b.id)))?a:b);used.add(p.id);p.owner=colors[i];p.homeworld=true;p.note='Capital inicial · '+(i+1);p.value=Math.max(p.value,c.capitalValue);factions[colors[i]]=(c.factionNames?.[i]||'Facção '+(i+1)).trim();starts.push({faction:colors[i],node_id:p.id});maps.push(distances(p.id));}
    // Round robin prevents one faction from taking all nearby neutral systems.
    for(let j=1;j<c.start;j++)for(let i=0;i<c.players;i++){let candidates=planets.filter(p=>!used.has(p.id)).sort((a,b)=>maps[i].get(a.id)-maps[i].get(b.id));let p=candidates[0];if(p){used.add(p.id);p.owner=colors[i];}}
  }
  let neutral=planets.filter(p=>p.owner==='neutral');for(let p of shuffle(neutral).slice(0,Math.round(neutral.length*c.neutral/100))){p.neutral_colony=true;p.note='Colônia neutra (metadado; guarnição depende do jogo).';}
  // Shift map to positive coordinates for the editor's background and fit.
  let minX=Math.min(...nodes.map(p=>p.x)),minY=Math.min(...nodes.map(p=>p.y));for(let p of nodes){p.x=round(p.x-minX+100);p.y=round(p.y-minY+100)}
  let allD=planets.map(p=>distances(p.id));let sum=0,ct=0,diam=0;for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){let d=allD[i].get(planets[j].id);sum+=d;ct++;diam=Math.max(diam,d)}
  let startD=starts.flatMap((s,i)=>starts.slice(i+1).map(t=>distances(s.node_id).get(t.node_id)));let stats={average:round(sum/ct),diameter:diam,min_start_distance:startD.length?Math.min(...startD):null,max_start_distance:startD.length?Math.max(...startD):null,conventional_components:componentsWithout('').length,articulations:nodes.filter(p=>componentsWithout(p.id).length>1).map(p=>p.name)};
  return {schema:'xwsg-map-v1',name:c.name||'Playtest procedural '+c.seed,description:`Gerado · ${layout} · semente ${c.seed} · ${n} planetas · ${k} setores`,seed:c.seed,generation:{...c,layout_resolved:layout,group_counts:counts},factions,starts,stats,nodes,routes};
}
