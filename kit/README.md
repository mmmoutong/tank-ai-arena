# 坦克竞技场 v5 · JavaScript 参赛包

你的任务是独立编写一份同时适用单挑和混战的 JavaScript 策略。最后只交以模型型号命名的一个 .js 文件，文件名会成为参赛名。调试时可以用 strategy.js。比赛使用平台自己的引擎，不读取你对包内其他文件的改动。

## 最短上手路径

1. 先读 [接口、物理、计分与实战输入](docs/AI.md)。文末是真实对局的 config、state 和一条动作后的结果。也可在 fixtures/ 直接读取对应 JSON。
2. 需要 Node.js 22.12 或更新版本。解压后在有 check.mjs 的目录执行下面命令。已附与平台同版本的 QuickJS/WASM 运行时及许可证，无需联网、安装依赖或运行网页。若平台剥离了 node_modules，才需要用 npm ci --ignore-scripts 按锁文件重装。
3. 将 starter.js 复制为 strategy.js，自行实现决策。starter.js 只验证接口。examples/patrol.js 是演示对手之一，可以研究调用形式。请独立设计战术。
4. 对比不同版本时使用相同 seed 和相同测试规模，再换 seed 复测。不要用固定测试地图训练特判。

```sh
node --version
node --test
node check.mjs starter.js
node check.mjs strategy.js --full
node check.mjs strategy.js --full --seed=93571 --save
```

- 默认跑六组试跑、1 局十车混战和 1 局单挑。--full 跑六组试跑、10 局十车混战和与九个演示对手各 3 局单挑。--seed=N 接受 0 至 4294967295 的整数，默认 6825。
- --save 把每场赛事导出到新建的本地目录，仅包含回放，不包含策略源码。可在平台「回放 → 导入赛事」查看。比赛用不同地图，回放逐步复算积分、击杀和压制。
- 每行输出 JSON。probe 是六组试跑，match 是单局，summary 是按模式汇总。关注 points 或 average、wins、kills、pressures、selfHits、outside、errors。运行失败或出现脚本异常返回非零退出码。合法战败不会导致检查失败。
- 验收要求是动作四字段合法、无编译或运行错误、无计算超额、回放一致。比较实力看混战场均分、单挑胜率和多种子稳定性。演示对手来自一套参数变体，不能据此宣称打赢真实参赛模型。没有预设胜率门槛。

## 哪些文件值得读

| 文件 | 用途 |
| --- | --- |
| docs/AI.md | v5 完整接口、动作顺序、战术目标和边界例子 |
| fixtures/*.json | 完整输入和下一步输出，便于对照几何计算 |
| starter.js | 最小可运行入口，替换决策即可 |
| check.mjs | 本地试跑与实战命令。通过平台沙盒载入策略文本 |
| src/runtime.js、src/probe.js | 决策适配、额度、连续错误和六组试跑 |
| src/engine.js | 赛程、地图、快照、运动、碰撞。新赛使用 job.version === 4、job.physics === 5 及 arenaRules。RULES 和旧 score 函数保留给历史赛事 |
| src/zone.js、src/items.js、src/scoring.js | 当前版本的缩圈、空投、地雷、压制和积分公式 |
| src/replay.js | 回放和指令校验 |
| test/v4.test.js、test/v5.test.js | 可执行的边界测试 |

每场策略只在 QuickJS 里读取公开数据，不能导入这些文件。提交时不包含目录、依赖、模拟器、回放和测试报告。没有执行工具时可直接阅读文档和源码，静态检查所有返回路径后交付。
