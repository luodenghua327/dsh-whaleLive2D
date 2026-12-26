// 统一分级标记（feature）规范（与 Rust `device_exec/feature.rs`、Python `feature_markers.py`、
// `docs/feature-tiers.md` 对齐）。字段固定：id / tier / optional / defaultEnabled / enabled。
// 鲸鱼娘角色插件属可选档（娱乐/展示向可选能力，不属于核心默认能力集）；
// 只有宿主在配置中显式启用（例如 pilosa profile 第 9 条 config.enabled=true）时才挂载。

export const TIER_DEFAULT_ON = 'default-on';
export const TIER_OPTIONAL = 'optional';
export const TIER_EXPERIMENTAL = 'experimental';

// id -> { tier, optional, defaultEnabled }
export const FEATURE_SPECS = {
  'WHALE-LIVE2D': { tier: TIER_OPTIONAL, optional: true, defaultEnabled: false },
};

export function feature(id, enabled, extra) {
  const spec = FEATURE_SPECS[id];
  if (!spec) throw new Error(`unknown feature id: ${id}`);
  const obj = {
    id,
    tier: spec.tier,
    optional: spec.optional,
    defaultEnabled: spec.defaultEnabled,
    enabled: Boolean(enabled),
  };
  if (extra) Object.assign(obj, extra);
  return obj;
}

// 供单测对账：登记表全部满足分级不变式。
export function validateSpecs() {
  for (const [id, spec] of Object.entries(FEATURE_SPECS)) {
    if (spec.tier === TIER_DEFAULT_ON) {
      if (spec.optional || !spec.defaultEnabled) throw new Error(`default-on invariant: ${id}`);
    } else if (spec.tier === TIER_OPTIONAL) {
      if (!spec.optional) throw new Error(`optional invariant: ${id}`);
    } else if (spec.tier === TIER_EXPERIMENTAL) {
      if (!spec.optional || spec.defaultEnabled) throw new Error(`experimental invariant: ${id}`);
    }
  }
  return true;
}