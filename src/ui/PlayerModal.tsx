// 球员详情弹窗（全局共用）：头像 + 18 项技能 + 常规/季后赛数据切换 + 生涯荣誉 + 合同
import { useEffect, useState } from 'react';
import type { Player, Team } from '../engine/types';
import { heightLabel, weightLabel, wingspanLabel, lbsLabel, feetLabel } from '../engine/gen';
import { ATTR_CN, POS_CN, attrKeysOrder, money, ovrClass, ovrLabel, fmt1, perGameOf } from './format';
import { PlayerFace } from './PlayerFace';

const barTier = (v: number) => (v >= 90 ? 'tier-elite' : v >= 80 ? 'tier-great' : v >= 70 ? 'tier-good' : 'tier-low');

const AWARD_PRIORITY = [
  'MVP', 'FMVP', '总冠军', '最佳防守',
  '最佳一阵', '最佳二阵', '最佳三阵',
  '防守一阵', '防守二阵',
  '最佳新秀', '最佳第六人',
  '新秀一阵', '新秀二阵',
];

function groupAwardsHistory(list: string[]): { label: string; count: number; seasons: string }[] {
  const map = new Map<string, string[]>();
  for (const raw of list) {
    const m = raw.match(/^(S\d+)\s+(.+)$/);
    const season = m ? m[1] : '';
    const title = m ? m[2] : raw;
    const arr = map.get(title) ?? [];
    if (season) arr.push(season);
    map.set(title, arr);
  }
  const orderOf = (title: string) => {
    const idx = AWARD_PRIORITY.indexOf(title);
    return idx >= 0 ? idx : 99;
  };
  return [...map.entries()]
    .sort((a, b) => orderOf(a[0]) - orderOf(b[0]) || b[1].length - a[1].length)
    .map(([label, seasons]) => ({
      label,
      count: Math.max(1, seasons.length),
      seasons: seasons.join('、'),
    }));
}

export function PlayerModal({
  player, team, roleLabel, onClose,
}: { player: Player; team?: Team | null; roleLabel?: string; onClose: () => void }) {
  const hasPo = (player.poGp ?? 0) > 0;
  const [statMode, setStatMode] = useState<'reg' | 'po'>('reg');
  const isPo = statMode === 'po' && hasPo;
  const pg = perGameOf(player, isPo);
  const activeStats = isPo ? (player.poStats ?? player.stats) : player.stats;
  const attrs = attrKeysOrder.map((k) => ({ k, v: player.attrs[k] }));
  const c = player.career;
  const cg = Math.max(1, c.gp);
  const depth = depthLabel();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal player-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="player-head">
            <PlayerFace p={player} size="lg" abbr={team?.abbr} />
            <div className={`ovr-badge ${ovrClass(player.ovr)}`}>{player.ovr}</div>
            <div>
              <div className="player-name">{player.name}</div>
              <div className="player-sub">
                {team ? `${team.city} ${team.name}` : (roleLabel ?? '自由球员')} · {POS_CN[player.pos]}/{POS_CN[player.secPos]} · {player.age}岁 · 潜力 {player.potential} 星
              </div>
              <div className="player-sub meas" title={`${feetLabel(player.height)}${player.weight ? ` · ${lbsLabel(player.weight)}` : ''}${player.wingspan ? ` · 臂展 ${feetLabel(player.wingspan)}` : ''}`}>
                📏 身高 {heightLabel(player.height)}
                {player.weight ? ` · 体重 ${weightLabel(player.weight)}` : ''}
                {player.wingspan ? ` · 臂展 ${wingspanLabel(player.wingspan)}` : ''}
              </div>
              <div className="player-sub dim">
                {player.nation !== '美国' ? `${player.nation} · ` : ''}NBA 第 {player.exp} 年 · 生涯 {c.gp} 场
                {c.gp > 0 ? `（场均 ${fmt1(c.pts / cg)}分 ${fmt1(c.reb / cg)}板 ${fmt1(c.ast / cg)}助）` : ''}
              </div>
              {(player.tags ?? []).length > 0 && (
                <div className="tag-row" style={{ marginTop: 4 }}>
                  {player.tags.map((t) => <span className="tag-badge" key={t}>{t}</span>)}
                </div>
              )}
            </div>
          </div>
          <button className="btn-ghost" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <div className="modal-col">
            <div className="sec-title">实战能力</div>
            {attrs.map(({ k, v }) => (
              <div className="attr-row" key={k}>
                <span className="attr-name">{ATTR_CN[k]}</span>
                <div className="attr-track">
                  <div className={`attr-fill ${barTier(v)}`} style={{ width: `${v}%` }} />
                </div>
                <span className="attr-val">{v}</span>
              </div>
            ))}
            <div className="attr-row">
              <span className="attr-name">综合</span>
              <div className="attr-track">
                <div className="attr-fill ovr-fill" style={{ width: `${player.ovr}%` }} />
              </div>
              <span className={`attr-val ovr-pill ${ovrClass(player.ovr)}`}>{player.ovr} {ovrLabel(player.ovr)}</span>
            </div>
            <div className="sec-title" style={{ marginTop: 12 }}>身体素质</div>
            <div className="body-fill">
              {(['strength', 'speed', 'stamina', 'vertical', 'agility', 'durability', 'hustle'] as const).map((k) => (
                <div className="attr-row" key={k}>
                  <span className="attr-name">{BODY_CN[k]}</span>
                  <div className="attr-track">
                    <div className={`attr-fill ${barTier(player.body[k])}`} style={{ width: `${player.body[k]}%` }} />
                  </div>
                  <span className="attr-val">{player.body[k]}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="modal-col">
            <div className="sec-title" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span>{isPo ? `季后赛数据（${pg.gp}场 · 场均）` : `常规赛数据（${pg.gp}场 · 场均）`}</span>
              {hasPo && (
                <span style={{ display: 'flex', gap: 4 }}>
                  <button className={`chip-btn ${statMode === 'reg' ? 'on' : ''}`} onClick={() => setStatMode('reg')}>常规赛</button>
                  <button className={`chip-btn ${statMode === 'po' ? 'on' : ''}`} onClick={() => setStatMode('po')}>季后赛</button>
                </span>
              )}
            </div>
            <div className="stat-grid">
              {[
                ['得分', fmt1(pg.pts)], ['篮板', fmt1(pg.reb)], ['助攻', fmt1(pg.ast)],
                ['抢断', fmt1(pg.stl)], ['盖帽', fmt1(pg.blk)], ['失误', fmt1(pg.tov)],
                ['出场', fmt1(pg.min)], ['投篮%', fmt1(pg.fg)], ['三分%', fmt1(pg.tp)],
                ['罚球%', fmt1(pg.ft)],
                ['进攻板', fmt1(activeStats.or / Math.max(1, pg.gp))],
                ['防守板', fmt1(activeStats.dr / Math.max(1, pg.gp))],
              ].map(([label, v]) => (
                <div className="stat-cell" key={String(label)}>
                  <div className="stat-v">{v}</div>
                  <div className="stat-l">{label}</div>
                </div>
              ))}
            </div>
            <div className="sec-title" style={{ marginTop: 12 }}>技术细分</div>
            <div className="skill-groups">
              {SKILL_GROUPS_UI.map((g) => (
                <div className="skill-group" key={g.title}>
                  <div className="skill-group-title">{g.title}</div>
                  {g.keys.map((k) => (
                    <div className="attr-row" key={k}>
                      <span className="attr-name">{SKILL_CN[k]}</span>
                      <div className="attr-track">
                        <div className={`attr-fill ${barTier(player.skills[k])}`} style={{ width: `${player.skills[k]}%` }} />
                      </div>
                      <span className="attr-val">{player.skills[k]}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
          <div className="modal-col">
            <div className="sec-title">合同</div>
            <div className="contract-box">
              <div className="money-big">{money(player.salary)}</div>
              <div className="mini-lines">
                <div>年薪（美元）</div>
                <div>{player.contractYears > 0 ? `剩余 ${player.contractYears} 年` : '自由身'}</div>
              </div>
            </div>
            <div className="sec-title" style={{ marginTop: 14 }}>定位与状态</div>
            <div className="mini-lines">
              <div>{ovrLabel(player.ovr)}{depth > 0 ? ` · ${POS_CN[player.pos]} 深度第 ${depth} 位` : ''} · 可打 {POS_CN[player.pos]}/{POS_CN[player.secPos]}</div>
              <div>潜力 {player.potential} 星</div>
              {player.injury && <div className="warn-text">🏥 {player.injury.type}，预计伤停 {player.injury.games} 场</div>}
            </div>
            {(player.awardsHistory?.length ?? 0) > 0 && (
              <>
                <div className="sec-title" style={{ marginTop: 14 }}>🏆 个人荣誉</div>
                <div className="tag-row">
                  {groupAwardsHistory(player.awardsHistory!).map((g) => (
                    <span className="tag-badge" key={g.label} title={g.seasons || undefined}>
                      {g.count > 1 ? `${g.label} ×${g.count}` : g.label}
                    </span>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  function depthLabel(): number {
    if (!team) return 0;
    const same = team.players.filter((p) => p.pos === player.pos).sort((a, b) => b.ovr - a.ovr);
    const idx = same.indexOf(player);
    return idx >= 0 ? idx + 1 : 0;
  }
}

const BODY_CN: Record<string, string> = {
  strength: '力量', speed: '速度', stamina: '体能', vertical: '弹跳', agility: '敏捷', durability: '耐久', hustle: '拼劲',
};

const SKILL_GROUPS_UI: { title: string; keys: (keyof Player['skills'])[] }[] = [
  { title: '得分能力', keys: ['layup', 'post', 'three', 'mid', 'ft'] },
  { title: '组织能力', keys: ['handle', 'pass', 'vision'] },
  { title: '防守能力', keys: ['perimeter', 'interior', 'steal', 'block', 'iq'] },
  { title: '篮板与身体', keys: ['or', 'dr', 'speed', 'strength', 'vertical'] },
];

const SKILL_CN: Record<string, string> = {
  layup: '篮下终结', post: '低位进攻', three: '三分投射', mid: '中距离', ft: '罚球',
  handle: '控球', pass: '传球', vision: '球场视野',
  perimeter: '外线防守', interior: '内线防守', steal: '抢断', block: '封盖', iq: '篮球智商',
  or: '进攻篮板', dr: '防守篮板', speed: '速度', strength: '力量', vertical: '弹跳',
};
