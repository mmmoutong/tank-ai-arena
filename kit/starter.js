// 仅验证四字段接口。请独立实现自己的决策。
let cfg
function init(config) {
  cfg = config
}
function update(state) {
  const m = state.me
  const ready = state.tick >= cfg.rules.fireFrom && m.ammo > 0 && m.cooldown === 0
  return { move: 1, turn: 0, fire: ready, useItem: m.item !== null }
}
function onEnd(result) {}
