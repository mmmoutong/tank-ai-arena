// All sample entrants run under the same limits as imported files.
export const palette = [
  '#74f5b4',
  '#ff9169',
  '#6eb8ff',
  '#ff80c0',
  '#ffdc69',
  '#bb9bff',
  '#57e6f5',
  '#e8ede8',
]
const src = `

// 迷宫巡逻。每隔数帧用广度优先搜索追踪对手，近距离躲避来弹。
let adj, goal, age=0, blocked=0, escape=0, sign=1
const cell=t=>Math.floor(t.x/60)+16*Math.floor(t.y/60)
function init({walls}){
  adj=Array.from({length:144},(_,i)=>[i-16,i+1,i+16,i-1].filter(j=>j>=0&&j<144&&Math.abs(i%16-j%16)<=1))
  for(const [x,y,u,v] of walls){
    if(x%60||y%60)continue
    const i=x/60+y/60*16,j=i-(x===u?1:16)
    adj[i]=adj[i].filter(a=>a!==j);adj[j]=adj[j].filter(a=>a!==i)
  }
}
function update({me:m,tanks,bullets,tick}){
  const others=tanks.filter(t=>t.alive&&t.id!==m.id)
  const dist=t=>(t.x-m.x)**2+(t.y-m.y)**2
  const e=others.sort((a,b)=>dist(a)-dist(b))[0]
  if(!e)return {move:0,turn:0,fire:false}
  const here=cell(m),target=cell(e)
  if(!goal||age--<=0||goal.start!==here){
    const q=[here],parent=[];parent[here]=-1
    for(let i=0;i<q.length&&parent[target]===undefined;i++)
      for(const v of adj[q[i]])if(parent[v]===undefined){parent[v]=q[i];q.push(v)}
    let k=target
    while(k!==here&&parent[k]!==here&&parent[k]!==undefined)k=parent[k]
    goal={start:here,x:k%16*60+30,y:Math.floor(k/16)*60+30}
    age=10+style
  }
  let direct=here===target||adj[here].includes(target)
  // Aim down straight passages.
  if(Math.abs(e.x-m.x)<19||Math.abs(e.y-m.y)<19){
    let k=here,inc=Math.abs(e.x-m.x)<19?Math.sign(target-here)*16:Math.sign(target-here)
    for(let i=0;i<16&&adj[k].includes(k+inc);i++){k+=inc;if(k===target){direct=true;break}}
  }
  const lead=Math.min(.38,Math.sqrt(dist(e))/240)*((style%4)*.23)
  let dx=direct?e.x+lead*e.vx-m.x:goal.x-m.x,dy=direct?e.y+lead*e.vy-m.y:goal.y-m.y
  let a=Math.atan2(dy,dx)-m.angle
  let diff=Math.atan2(Math.sin(a),Math.cos(a))
  let move=Math.abs(diff)<1.25?1:0,turn=Math.abs(diff)<.035?0:Math.sign(diff)
  let fire=direct&&Math.abs(diff)<.12&&m.ammo>0
  if(!direct&&Math.random()<.002*(style+1))fire=true
  if(!direct&&Math.abs(m.vx)+Math.abs(m.vy)<1&&move)blocked++;else blocked=0
  if(blocked>5){escape=14;sign=Math.random()<.5?-1:1}
  if(escape>0){escape--;move=-1;turn=sign;fire=false}
  for(const p of bullets){
    if(p.owner===m.id&&!p.bounces)continue
    const x=p.x-m.x,y=p.y-m.y,t=-(x*p.vx+y*p.vy)/57600
    if(t>0&&t<.25+style*.018&&(x+t*p.vx)**2+(y+t*p.vy)**2<400){
      move=((x+t*p.vx)*Math.cos(m.angle)+(y+t*p.vy)*Math.sin(m.angle)>0)?-1:1
      break
    }
  }
  return {move,turn,fire}
}
`
const samples = [
  '6.3astra',
  'Sonnet5.5',
  'Gemini 4N',
  'DeepSeek V4.2',
  'Opus 5.5',
  'MiMo 2.1',
  'Kimi K2.5',
  'GLM-5',
].map((name, i) => ({
  name,
  color: palette[i],
  version: '示例',
  id: 'demo' + i,
  code: 'const style = ' + i + '\n' + src,
}))

export { samples }
