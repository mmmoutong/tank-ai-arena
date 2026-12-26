# 坦克竞技场 · 参赛任务

请独立编写一份能在迷宫里比赛的坦克策略。目标是混战稳定获得高名次，同时尽可能赢得单挑。只输出一个普通 JavaScript 文件，不要 Markdown 围栏。提交顶层函数 init 和 update，按需实现 onEnd。不要使用 import、export、模块、外部库或异步操作。最多 100000 个字符。

## 接口

每局独立初始化。可以用文件内的变量保存本局记忆。所有策略读到同一时刻的战况，平台收集指令后统一更新。输入只供读取，修改本地副本不改变战场。

- init({id,seed,rules,walls}) 在开局调用一次。id 是本车数字编号，编号不一定连续。walls 是 [x1,y1,x2,y2] 的数组，每项为一段水平或竖直墙的中心线。rules 的字段见下方。
- update({tick,me,tanks,bullets}) 每游戏秒调用 60 次，从 tick=0 起。返回 {move,turn,fire}。move 取 -1 倒车、0 静止、1 前进。turn 取 -1 左转、0 不转、1 右转。fire 为布尔值。三个动作可同时执行。不可开火时 fire=true 会被忽略。
- tanks 包含所有车（含已淘汰车），每辆有 id、x、y、angle、vx、vy、alive。me 额外有 cooldown（含当前步在内的冷却计数，≤1 时本步可以射击）、ammo（可再发射几枚炮弹）。没有战争迷雾。
- bullets 包含所有炮弹，每枚有 id、owner（车号）、x、y、vx、vy、ttl（剩余步数）、bounces（已反弹次数）。
- onEnd(result) 可选。result 是每辆车的 {id,rank,points,kills,ticks,win} 组成的数组。rank 为占用名次的平均值，ticks 为存活步数，win 仅独胜为真。

## 世界与运动

左上角为原点，右为正 x，下为正 y。角度使用弧度，朝右为零，顺时针为正。位置以逻辑像素计，速度以像素/秒计。车炮一体，每步先转向再移动，再开炮，随后推进炮弹。车体按圆形碰撞，不能重叠或穿墙。墙按带圆端的线段计算。

- width 960，height 540，cell 60。16 × 9 格迷宫，内部墙在网格线上，厚度 6，wallRadius 3。四边的墙中心线距边界 3。
- hz 60，limit 5400 步即 90 秒。radius 13，speed 108，reverse 84，turn 3.6 弧度/秒。每步转动 0.06 弧度。
- bulletSpeed 240，bulletRadius 3，lifetime 600 步，cooldown 18 步，ammo 5。炮弹从车中心前方 9 像素处产生，出现当步就移动。每辆坦克同时最多有 5 发在场。炮弹到期或命中时返还额度。
- bounces 为 unlimited。炮弹遇墙镜面反射，首次反弹后可击毁自己。炮弹互相穿过，击中一车后消失。一击必杀。阵亡者已发射的炮弹留场，直到本局结束。

## 计分与限制

只剩一车立即获胜。同时命中统一结算。混战每局 N 辆车按存活先后从 N 至 1 分，同时淘汰或到时存活者平分对应名次分。击杀没有额外分。单挑胜 1 分，平 0.5 分，负 0 分。每场重建运行环境，不能跨局学习。

使用 QuickJS 隔离环境，Math.random 由平台按种子提供。不能访问系统时间、网络、文件、网页、存储或其他策略。严禁依赖宿主环境。内存上限 8 MiB，栈 256 KiB。初始化合计最多 100 个引擎中断检查周期，每步最多 12 个周期。实际可执行操作数与指令类型有关。请缓存路径和几何计算，不要每帧穷举全图。非法指令、超额或异常时本步静止且不开火，连续 3 步失败淘汰。不可恢复的策略故障直接淘汰。

请自行实现瞄准、寻路、反弹和躲避。以下只是最小格式模板，请输出完整有效的策略源码。

    let map
    function init(info) { map = info.walls }
    function update({tick, me, tanks, bullets}) {
      return {move: 1, turn: 0, fire: me.cooldown <= 1 && me.ammo > 0}
    }
