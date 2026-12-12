// 新秀榜（选秀预测名单）：位置筛选 / 姓名搜索 / 球探估算区间 / 体测数据
import { useMemo, useState } from 'react';
import type { Player, Pos } from '../engine/types';
import { heightLabel, weightLabel, wingspanLabel, lbsLabel, feetLabel, scoutedOvrRange } from '../engine/gen';
import { POS_CN, ovrClass } from './format';
import { PlayerFace } from './PlayerFace';
import { PlayerModal } from './PlayerModal';
import type { GameApi } from './useGame';

export function DraftView({ api }: { api: GameApi }) {
  const l = api.league!;
  const [view, setView] = useState<Player | null>(null);
  const [sortBy, setSortBy] = useState<'ovr' | 'age' | 'height'>('ovr');
  const [posFilter, setPosFilter] = useState<Pos | 'ALL'>('ALL');
  const [query, setQuery] = useState('');

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const arr = (l.nextDraftClass ?? []).filter((p) => {
      if (posFilter !== 'ALL' && p.pos !== posFilter && p.secPos !== posFilter) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
    if (sortBy === 'ovr') arr.sort((a, b) => b.ovr - a.ovr || a.id - b.id);
    else if (sortBy === 'age') arr.sort((a, b) => a.age - b.age || b.ovr - a.ovr);
    else arr.sort((a, b) => b.height - a.height || b.ovr - a.ovr);
    return arr;
  }, [l.nextDraftClass, l.nextDraftClass?.length, sortBy, posFilter, query]);

  const draftYear = l.year + 1;
  const myPicks = (l.draftPool ?? [])
    .map((pk, i) => ({ pk, i }))
    .filter((x) => x.pk.o === l.userTeamId && x.pk.year === draftYear);

  const best = (l.nextDraftClass ?? [])[0];
  const count80 = (l.nextDraftClass ?? []).filter((p) => p.ovr >= 80).length;

  return (
    <div className="view view-full">
      <div className="status-strip">
        <div className="chip strong">🎓 {draftYear} 年选秀预测榜</div>
        <div className="chip">共 {(l.nextDraftClass ?? []).length} 名新秀 · 顶尖(≥80) {count80} 人</div>
        <div className="chip">
          选秀时间：{l.offseason ? '休赛期进行中' : `${l.year} 赛季结束后`}
        </div>
        <div className="chip">
          我的签：{myPicks.length ? myPicks.map((x) => `${x.pk.year} ${x.pk.round === 1 ? '首轮' : '次轮'}`).join(' · ') : '无（已被交易）'}
        </div>
      </div>

      <div className="action-card card-col">
        <div className="card-head">
          <div className="action-title">
            📋 球探报告 · 状元热门：{best ? `${best.name}（${POS_CN[best.pos]} · 潜力 ${best.potential} 星 · ${best.age}岁 ${heightLabel(best.height)}）` : '暂无'}
          </div>
          <div className="head-tools">
            <button className={`chip-btn ${sortBy === 'ovr' ? 'on' : ''}`} onClick={() => setSortBy('ovr')}>按实力</button>
            <button className={`chip-btn ${sortBy === 'age' ? 'on' : ''}`} onClick={() => setSortBy('age')}>按年龄</button>
            <button className={`chip-btn ${sortBy === 'height' ? 'on' : ''}`} onClick={() => setSortBy('height')}>按身高</button>
          </div>
        </div>
        <div className="filter-bar">
          <input
            className="filter-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索新秀姓名…"
          />
          {(['ALL', 'PG', 'SG', 'SF', 'PF', 'C'] as const).map((k) => (
            <button key={k} className={`chip-btn ${posFilter === k ? 'on' : ''}`} onClick={() => setPosFilter(k)}>
              {k === 'ALL' ? '全部' : POS_CN[k]}
            </button>
          ))}
        </div>

        <div className="draft-board">
          <div className="db-head">
            <span>预测</span><span>球员</span><span>位置</span><span>年龄</span>
            <span>身高</span><span>体重</span><span>臂展</span><span>球探估测</span><span>潜力</span><span>国籍</span>
          </div>
          {list.map((p, i) => {
            const sc = scoutedOvrRange(l.seed + l.season, p);
            return (
              <div className="db-row" key={p.id} onClick={() => setView(p)}>
                <span className="db-rank">{i + 1}</span>
                <span className="db-name">
                  <PlayerFace p={p} size="xs" />
                  {p.name}
                </span>
                <span className="db-pos">{POS_CN[p.pos]}</span>
                <span>{p.age}岁</span>
                <span title={feetLabel(p.height)}>{heightLabel(p.height)}</span>
                <span title={p.weight ? lbsLabel(p.weight) : ''}>{p.weight ? weightLabel(p.weight) : '-'}</span>
                <span title={p.wingspan ? feetLabel(p.wingspan) : ''}>{p.wingspan ? wingspanLabel(p.wingspan) : '-'}</span>
                <span>
                  <span className={`ovr-badge sm ${ovrClass(sc.mid)}`}>{sc.lo}-{sc.hi}</span>
                </span>
                <span className="db-pot">{'★'.repeat(Math.max(1, Math.min(10, p.potential)))}</span>
                <span className="db-nation">{p.nation}</span>
              </div>
            );
          })}
          {list.length === 0 && <div className="hint">暂无符合条件的新秀</div>}
        </div>
      </div>

      {view && <PlayerModal player={view} team={null} roleLabel="选秀新秀" onClose={() => setView(null)} />}
    </div>
  );
}
