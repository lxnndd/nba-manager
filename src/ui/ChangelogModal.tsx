import { useEffect } from 'react';

const VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.2.0';

const ITEMS: string[] = [
  '🎨 视觉与布局全面升级：赛场深色主题、顶栏球队胶囊、双栏赛程卡片、交易与属性页单行对齐、新秀潜能分级色条。',
  '🏆 十年王朝长线平衡：收紧工资帽与自由市场生态、确保乐透区持续产出 90+ 天才新秀、优化助攻分布与 MVP 审美疲劳机制、荣誉殿堂完整保留退役传奇姓名。',
  '🏀 比赛与经理掌控力提升：新增 6 犯毕业、体能与罚球细化模拟、休赛期到期球员自主续约/放走、裁员 50% 死钱与防误点确认、新援 25 天交易冷静期。',
  '💾 存档与轻量化升级：3 个独立存档槽位 + 自动备份与关窗同步落盘；头像与比赛背景全面转 WebP，体积大幅瘦身，修复受限权限下双击报错。',
];

export function ChangelogModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal changelog-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="changelog-title">🎉 更新到 v{VERSION}！</div>
          <button className="btn-ghost" onClick={onClose}>✕</button>
        </div>
        <ul className="changelog-list">
          {ITEMS.map((t) => <li key={t}>{t}</li>)}
        </ul>
        <div className="btn-row" style={{ marginTop: 4 }}>
          <button className="btn primary" onClick={onClose}>知道了，开始游戏！</button>
        </div>
      </div>
    </div>
  );
}
