# 坦克竞技场 v5 · ONNX 参赛包

请提交一个内嵌权重的 `.onnx` 文件。单挑与混战共用同一个模型，运行时只读 `obs`，返回 36 个动作分数。先读 [参赛规格与比赛规则](docs/ONNX.md)，再对照输入样例。比赛由本机竞技场执行，模型制作过程由参赛者自行安排。

## 核对接口

1. `fixtures/duel/obs.json` 和 `fixtures/cup/obs.json` 分别是一对一和十车局面的 384 个输入值。按 float32 转成一行，形状为 [1,384]。同目录的 config.json 与 state.json 用于核对编码，比赛时模型不会收到这两个文件。
2. 在自己的推理环境中，检查两组输入都返回名为 `logits` 的 float32[1,36]，且全部分数有限。每行最大值的第一个下标就是动作编号，详见 `fixtures/actions.json`。编号 4 表示原地等待，5 表示直行，13 表示停车开火。
3. 在 Node.js 22.12 或更新版本下，可在本目录运行下方静态检查。已附检查器和许可证，无需联网或安装依赖。

```sh
node check.mjs examples/ArenaSmoke.onnx
node check.mjs player.onnx
```

检查器使用竞技场同一套格式与额度检查逻辑，输出文件字节数、opset、乘加数与节点输出元素数。它不执行模型，不能验证数值、运行时兼容性或战斗表现。请将最终模型拖入竞技场「策略库」进行本地试跑。

## 包内参考

- `examples/ArenaSmoke.onnx` 用于核对接口，不代表竞技水平。
- `src/features.js` 定义输入编码和动作选择。`src/model-limits.js` 定义额度。
- `src/engine.js`、`src/contact.js`、`src/zone.js`、`src/items.js`、`src/scoring.js` 包含比赛规则。新赛程使用版本 4 和物理版本 5。
- `validator.mjs` 是由平台校验代码打包的离线检查器。所有参考代码只供阅读或本地核对，提交文件只需包含 ONNX 模型。
