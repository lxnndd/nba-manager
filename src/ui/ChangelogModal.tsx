// v1.0.3 更新弹窗（公测版）：只写本次更新内容
const VERSION = '1.0.3';

const ITEMS: string[] = [
  '📈 球员成长与衰老真正进入实战：休赛期加点与老将下滑现在会同步改变比赛里的投篮、防守、篮板和传球表现，并刷新球星风格标签。',
  '💾 存档更稳：写盘改为临时文件原子替换防坏档；切回主菜单或关闭窗口自动补存最后一步；便携版回退存档不再落在临时目录。',
  '⚖️ 修复选秀与交易漏洞：已选完的选秀权不能再被二次交易；手动选完第 60 签自动收尾；交易截止日后旧 AI 报价失效；搜索器不再动用已锁定球员。',
  '🏀 修复比赛模拟细节：手动轮换伤病潮不再 4 打 5；修正加时赛时长翻倍与被盖帽不计出手；季后赛恢复 2-2-1-1-1 主客场交替；乐透概率校准为 100%。',
  '⚡ 内存与流畅度优化：50 张背景照片改为按需预加载大幅降内存；球员数据榜去掉重复遍历更顺滑；修复更新弹窗符号裸显、自由球员/新秀详情错显队名等界面小错。',
];

export function ChangelogModal({ onClose }: { onClose: () => void }) {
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
