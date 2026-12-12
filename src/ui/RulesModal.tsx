import { useEffect } from 'react';

export const RULES: { icon: string; title: string; items: string[] }[] = [
  {
    icon: '🎯', title: '目标与赛季流程',
    items: [
      '你是一支 NBA 球队的总经理：82 场常规赛 → 季后赛（七场四胜制）→ 总决赛。',
      '赛季结束后进入休赛期：处理到期合同 → 乐透抽签 → 选秀大会 → 7 天自由市场 → 选定下季风格。',
      '常规赛截止日（第 110 天）前与休赛期抽签后 3 天可进行交易，其余时段可在自由市场补员。',
    ],
  },
  {
    icon: '🏀', title: '阵容、轮换与体力',
    items: [
      '名单上限 17 人（开季前需裁到 15 人）；每场 6 次犯规离场，体能影响高负荷出场末段手感。',
      '在轮换卡片里可调上场时间与球权权重，同列拖动排位、跨列拖动切换主副位置；点位置标题可切换战术发起位置。',
      '球队化学反应、纪律、商业价值与球星标签羁绊都会实际影响比赛攻防与签约吸引力。',
    ],
  },
  {
    icon: '💰', title: '工资帽、死钱与签约',
    items: [
      '工资帽 1.54 亿 · 奢侈税线 1.87 亿 · 第二土豪线（硬顶）2.0 亿。',
      '帽下有空间可自由签约；超帽后可用底薪（≤300 万）或中产（≤1300 万，每季 1 次，超税线无中产）。',
      '休赛期裁掉有薪球员会产生 50% 当季死钱占用工资帽；刚签约或刚交易来的球员常规赛内有 25 天交易冷静期。',
    ],
  },
  {
    icon: '🔁', title: '交易规则',
    items: [
      '超奢侈税线球队交易后薪金不能增加、不能打包多人且选秀权被冻结；超硬顶球队仅可做严格减薪交易脱困。',
      'OVR ≥ 85 为球队核心，必须用同等或更高档的核心置换；各队前二当家还带有 1.5 倍溢价。',
      '可在交易页给自有球员「上锁」，锁定后不会被 AI 报价或自动选作筹码。',
    ],
  },
  {
    icon: '🎓', title: '选秀与成长',
    items: [
      '两轮共 60 签，14 支乐透队抽签决定前 4 顺位；新秀榜提前一年展示球探估算区间与体测数据。',
      '休赛期按年龄、潜力星级与上季出场时间成长；「青春风暴」加快 25 岁以下成长，「球星成色」减缓老将衰退。',
    ],
  },
  {
    icon: '💾', title: '多槽位存档',
    items: [
      '支持 3 个独立存档位，每次操作自动保存并保留一份上一版备份，支持随时在顶部手动保存。',
    ],
  },
];

export function RulesModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal rules-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="modal-title">📖 玩法与规则总览</div>
          <button className="btn-ghost" onClick={onClose}>✕</button>
        </div>
        <div className="rules-modal-body">
          <div className="rules-wrap">
            {RULES.map((sec) => (
              <div className="rules-card" key={sec.title}>
                <div className="rc-title">{sec.icon} {sec.title}</div>
                <ul className="rc-list">
                  {sec.items.map((it) => <li key={it}>{it}</li>)}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
