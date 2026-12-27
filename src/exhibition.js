import { palette } from './palette.js'

// All exhibition tanks use the public API, including the same QuickJS limits.
const driver = `
// 竞技场示例。按通路距离追击，提前抢占补给落点，车头瞄准预计交会点。
let adj, walls, plan, stuck=0, reverse=0, flank=0, side=1
const cell=t=>Math.floor(t.x/60)+16*Math.floor(t.y/60)
const center=k=>({x:k%16*60+30,y:Math.floor(k/16)*60+30})
function init(c){
  walls=c.walls
  adj=Array.from({length:144},(_,i)=>[i-16,i+1,i+16,i-1].filter(j=>j>=0&&j<144&&Math.abs(i%16-j%16)<=1))
  for(const [x,y,u] of walls){
    if(x%60||y%60)continue
    const i=x/60+y/60*16,j=i-(x===u?1:16)
    adj[i]=adj[i].filter(a=>a!==j);adj[j]=adj[j].filter(a=>a!==i)
  }
}
function sight(a,b){
  for(const [x,y,u,v] of walls){
    const t=x===u?(x-a.x)/(b.x-a.x):(y-a.y)/(b.y-a.y)
    if(!(t>0&&t<1))continue
    const z=x===u?a.y+(b.y-a.y)*t:a.x+(b.x-a.x)*t
    if(x===u?z>=y-6&&z<=v+6:z>=x-6&&z<=u+6)return false
  }
  return true
}
function update({me:m,tanks,bullets,tick,zone,drop,pickups,mines}){
  const here=cell(m), dist=t=>(t.x-m.x)**2+(t.y-m.y)**2
  if(!plan||plan.here!==here||tick>=plan.until||!tanks.some(t=>t.id===plan.enemy&&t.alive)){
    const q=[here],parent=[],len=[]
    parent[here]=-1;len[here]=0
    for(let i=0;i<q.length;i++)for(const v of adj[q[i]])if(parent[v]===undefined){
      parent[v]=q[i];len[v]=len[q[i]]+1;q.push(v)
    }
    const enemies=tanks.filter(t=>t.alive&&t.id!==m.id)
    const cost=t=>len[cell(t)]+Math.sqrt(dist(t))/160
    enemies.sort((a,b)=>cost(a)-cost(b))
    const e=enemies.find(t=>dist(t)<330*330&&sight(m,t))
    const enemy=e||enemies[0]
    if(!enemy)return {move:0,turn:0,fire:false,useItem:false}
    let target=cell(enemy)
    const boxes=pickups.concat(drop?[drop]:[]).sort((a,b)=>cost(a)-cost(b))
    if(!m.item&&boxes.length&&len[cell(boxes[0])]<6+style%3)target=cell(boxes[0])
    const safe=zone.nextCells.length&&zone.nextTick-tick<320?zone.nextCells:zone.cells
    const retreat=safe.length&&!safe.includes(here)
    if(retreat||safe.length&&!safe.includes(target)&&len[target]>3){
      target=q.find(k=>safe.includes(k))
    }
    let k=target
    while(k!==here&&parent[k]!==here)k=parent[k]
    const p=center(k), c=center(here)
    // Align before rounding a corner.
    if(k!==here&&Math.abs(k-here)===1&&Math.abs(c.y-m.y)>13)p.x=c.x
    if(k!==here&&Math.abs(k-here)===16&&Math.abs(c.x-m.x)>13)p.y=c.y
    plan={here,enemy:enemy.id,direct:e&&!retreat,goal:p,until:tick+7+style%4}
  }
  const e=tanks.find(t=>t.id===plan.enemy), d=Math.sqrt(dist(e))
  const lead=Math.min(.65,d/240)*(.62+style%4*.13)
  const point=plan.direct?{x:e.x+lead*e.vx,y:e.y+lead*e.vy}:plan.goal
  const a=Math.atan2(point.y-m.y,point.x-m.x)-m.angle
  const diff=Math.atan2(Math.sin(a),Math.cos(a))
  let move=Math.abs(diff)<.94?1:0,turn=Math.abs(diff)<.031?0:Math.sign(diff)
  let fire=!!plan.direct&&Math.abs(diff)<.076+10/(d+20)
  if(plan.direct&&d<145+style*8&&Math.abs(diff)<1.2)move=-1
  if(plan.direct&&m.cooldown===17&&d>89){
    flank=26+style%6
    side=Math.sin(m.angle-Math.atan2(e.y-m.y,e.x-m.x))>0?1:-1
  }
  if(flank){flank--;move=1;turn=side;fire=false}
  if(!plan.direct&&d<180&&tick%83===style*6&&m.ammo>3&&Math.abs(diff)<.32)fire=true
  if(move&&Math.abs(m.vx)+Math.abs(m.vy)<2)stuck++;else stuck=0
  if(stuck>5){reverse=13;stuck=0;plan=null}
  if(reverse){reverse--;move=-1;turn=style%2?1:-1;fire=false}
  for(const p of bullets){
    if(p.owner===m.id&&!p.bounces)continue
    const x=p.x-m.x,y=p.y-m.y,t=-(x*p.vx+y*p.vy)/57600
    if(!flank&&t>0&&t<.34+style*.012&&(x+t*p.vx)**2+(y+t*p.vy)**2<490){
      move=((x+t*p.vx)*Math.cos(m.angle)+(y+t*p.vy)*Math.sin(m.angle)>0)?-1:1
      if(!fire)turn=style%2?1:-1
      break
    }
  }
  if(mines.some(b=>b.explodeTick!==null&&dist(b)<1600))move=1
  return {move,turn,fire,useItem:m.item==='rapid'?d<240:m.item==='mine'?d<260:!!m.item}
}
`
export const exhibition = [
  '赤隼',
  '焰尾',
  '深蓝',
  '蔷薇',
  '流金',
  '紫电',
  '冰川',
  '霜刃',
  '火线',
  '青柠',
].map((name, i) => ({
  name,
  version: '示例',
  id: 'demo-v4-' + i,
  color: palette[i],
  code: 'const style = ' + i + '\n' + driver,
}))
