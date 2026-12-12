// 赛季中自由球员市场：搜索 / 排序 / 位置与可签筛选 / 快捷报价
import { useMemo, useState } from 'react';
import { askFor, signFreeAgentNow, canSign, MIN_SALARY, MID_LEVEL, type FaResult } from '../engine/offseason';
import { SALARY_CAP, TAX_LINE, ROSTER_MAX, payrollOf } from '../engine/league';
import { money, ovrClass, POS_CN } from './format';
import { PlayerFace } from './PlayerFace';
import { PlayerModal } from './PlayerModal';
import type { Player, Pos } from '../engine/types';
import type { GameApi } from './useGame';

interface DraftOffer { years: number; salary: number }

export function FreeMarketView({ api }: { api: GameApi }) {
  const l = api.league!;
  const me = l.teams[l.userTeamId];
  const [offers, setOffers] = useState<Record<number, DraftOffer>>({});
  const [lastResult, setLastResult] = useState<FaResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<Player | null>(null);
  const [posFilter, setPosFilter] = useState<Pos | 'ALL'>('ALL');
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'ovr' | 'age' | 'ask'>('ovr');
  const [onlyAffordable, setOnlyAffordable] = useState(false);

  const payroll = payrollOf(me);
  const overCap = payroll > SALARY_CAP;
  const overTax = payroll > TAX_LINE;
  const rosterFull = me.players.length >= ROSTER_MAX;

  const faSorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...l.freeAgents]
      .filter((p) => {
        if (posFilter !== 'ALL' && p.pos !== posFilter && p.secPos !== posFilter) return false;
        if (q && !p.name.toLowerCase().includes(q)) return false;
        if (onlyAffordable && !canSign(l, me, Math.round((askFor(p) * 0.85) / 10) * 10)) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'age') return a.age - b.age || b.ovr - a.ovr;
        if (sortBy === 'ask') return askFor(a) - askFor(b) || b.ovr - a.ovr;
        return b.ovr - a.ovr || b.potential - a.potential || a.id - b.id;
      });
  }, [l, l.freeAgents, l.freeAgents.length, posFilter, query, sortBy, onlyAffordable, me]);

  const posCount = useMemo(() => {
    const c: Record<string, number> = { ALL: l.freeAgents.length, PG: 0, SG: 0, SF: 0, PF: 0, C: 0 };
    for (const p of l.freeAgents) {
      c[p.pos] = (c[p.pos] ?? 0) + 1;
      if (p.secPos && p.secPos !== p.pos) c[p.secPos] = (c[p.secPos] ?? 0) + 1;
    }
    return c;
  }, [l.freeAgents, l.freeAgents.length]);

  const toggleOffer = (pid: number) => {
    setOffers((prev) => {
      const next = { ...prev };
      if (next[pid]) delete next[pid];
      else {
        const p = l.freeAgents.find((x) => x.id === pid);
        if (p) next[pid] = { years: 1, salary: askFor(p) };
      }
      return next;
    });
  };

  const doSign = (pid: number) => {
    const o = offers[pid];
    if (!o || busy) return;
    setBusy(true);
    setTimeout(() => {
      try {
        const r = signFreeAgentNow(l, me.id, pid, o.years, o.salary);
        setLastResult(r);
        if (r.ok) {
          setOffers((prev) => {
            const n = { ...prev };
            delete n[pid];
            return n;
          });
        }
        api.tick();
      } catch (e) {
        setLastResult({ pid, name: '?', ok: false, won: false, teamId: -1, years: 0, salary: 0, note: e instanceof Error ? e.message : String(e) });
      } finally {
        setBusy(false);
      }
    }, 10);
  };

  const offeredList = Object.entries(offers).map(([pid, o]) => ({ pid: Number(pid), ...o }));

  return (
    <div className="view view-full">
      <div className="status-strip">
        <div className="chip">赛季 {l.season} · {l.year}</div>
        <div className="chip strong">{me.city} {me.name}</div>
        <div className="chip">
          工资单 {money(payroll)}
          {overTax
            ? <span className="warn-text">（超税线：仅底薪）</span>
            : overCap ? <span className="warn-text">（超帽：底薪或中产）</span> : null}
        </div>
        <div className="chip">剩余空间 {money(Math.max(0, SALARY_CAP - payroll))} · 自由市场 {l.freeAgents.length} 人</div>
      </div>

      <div className="action-card card-col">
        <div className="card-head">
          <div className="action-title">💼 自由球员市场</div>
          <div className="head-tools">
            {(['ALL', 'PG', 'SG', 'SF', 'PF', 'C'] as const).map((k) => (
              <button key={k} className={`chip-btn ${posFilter === k ? 'on' : ''}`} onClick={() => setPosFilter(k)}>
                {k === 'ALL' ? '全部' : POS_CN[k]} <span className="dim">{posCount[k] ?? 0}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="filter-bar">
          <input
            className="filter-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索球员姓名…"
          />
          <select className="filter-select" value={sortBy} onChange={(e) => setSortBy(e.target.value as 'ovr' | 'age' | 'ask')}>
            <option value="ovr">按总评降序</option>
            <option value="age">按年龄升序</option>
            <option value="ask">按要价升序</option>
          </select>
          <label className="filter-check">
            <input type="checkbox" checked={onlyAffordable} onChange={(e) => setOnlyAffordable(e.target.checked)} />
            <span>仅看可签</span>
          </label>
          <span className="dim">显示 {faSorted.length} / {l.freeAgents.length} 人</span>
        </div>
        {rosterFull && <div className="warn-text" style={{ marginBottom: 8 }}>⚠️ 名单已满 {ROSTER_MAX} 人：请先裁人或交易腾出名额。</div>}

        <div className="fa-table">
          {faSorted.map((p) => (
            <div key={p.id} className={`fa-row ${offers[p.id] ? 'offered' : ''}`}>
              <PlayerFace p={p} size="xs" />
              <span className={`ovr-badge sm ${ovrClass(p.ovr)}`}>{p.ovr}</span>
              <span className="fa-name" title="点击查看球员信息" onClick={() => setView(p)}>{p.name}</span>
              <span className="fa-pos">{POS_CN[p.pos]}/{POS_CN[p.secPos]}</span>
              <span className="fa-age">{p.age}岁 · 潜 {p.potential}星</span>
              <span className="fa-pot" title={`生涯：${p.career.gp} 场 · ${Math.round(p.career.pts)} 分 · ${Math.round(p.career.reb)} 板`}>{p.career.gp > 0 ? `生涯 ${p.career.gp} 场` : '新人'}</span>
              <span className="fa-ask">要价 {money(askFor(p))}</span>
              {offers[p.id] && <span className="offer-tag">{offers[p.id].years}年×{money(offers[p.id].salary)}</span>}
              <button
                className={`btn ${offers[p.id] ? 'danger' : 'primary'} sm`}
                disabled={rosterFull && !offers[p.id]}
                onClick={() => toggleOffer(p.id)}
              >
                {offers[p.id] ? '取消' : '🤝 报价'}
              </button>
            </div>
          ))}
          {faSorted.length === 0 && <div className="hint">没有符合条件的自由球员</div>}
        </div>

        {offeredList.length > 0 && (
          <div className="offer-panel">
            <div className="sec-title">📋 报价清单（{offeredList.length} 人）</div>
            {offeredList.map(({ pid, years, salary }) => {
              const p = l.freeAgents.find((x) => x.id === pid);
              if (!p) return null;
              const ask = askFor(p);
              const floor85 = Math.max(250, Math.ceil((ask * 0.85) / 10) * 10);
              return (
                <div className="offer-item" key={pid}>
                  <span className="fa-name">{p.name} <span className={`ovr-badge sm ${ovrClass(p.ovr)}`}>{p.ovr}</span></span>
                  <span className="years-chips">
                    {[1, 2, 3, 4].map((y) => (
                      <button key={y} className={`chip-btn ${y === years ? 'on' : ''}`} onClick={() => setOffers((prev) => ({ ...prev, [pid]: { ...prev[pid], years: y } }))}>{y}年</button>
                    ))}
                  </span>
                  <span className="salary-stepper">
                    <button className="btn sm" onClick={() => setOffers((prev) => ({ ...prev, [pid]: { ...prev[pid], salary: Math.max(250, prev[pid].salary - 100) } }))}>−100</button>
                    <input
                      className="salary-num-input"
                      type="number"
                      min={250}
                      max={4200}
                      step={50}
                      value={salary}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (!Number.isNaN(v)) setOffers((prev) => ({ ...prev, [pid]: { ...prev[pid], salary: Math.max(250, Math.min(4200, v)) } }));
                      }}
                    />
                    <span className="dim">万/年</span>
                    <button className="btn sm" onClick={() => setOffers((prev) => ({ ...prev, [pid]: { ...prev[pid], salary: Math.min(4200, prev[pid].salary + 100) } }))}>+100</button>
                    <button className="btn sm" onClick={() => setOffers((prev) => ({ ...prev, [pid]: { ...prev[pid], salary: floor85 } }))}>85%底线</button>
                    <button className="btn sm" onClick={() => setOffers((prev) => ({ ...prev, [pid]: { ...prev[pid], salary: ask } }))}>按要价</button>
                    {!overTax && !l.midUsed[me.id] && (
                      <button className="btn sm" onClick={() => setOffers((prev) => ({ ...prev, [pid]: { ...prev[pid], salary: MID_LEVEL } }))}>中产</button>
                    )}
                    <button className="btn sm" onClick={() => setOffers((prev) => ({ ...prev, [pid]: { ...prev[pid], salary: MIN_SALARY } }))}>底薪</button>
                  </span>
                  <button className="btn primary sm" disabled={busy} onClick={() => doSign(pid)}>✍️ 签约</button>
                </div>
              );
            })}
          </div>
        )}

        {lastResult && (
          <div className="settle-summary">
            <div className={`settle-item ${lastResult.ok ? 'ok' : 'no'}`}>
              {lastResult.ok ? '✅' : '❌'} {lastResult.name}：{lastResult.note}
              {lastResult.ok && <span>（{lastResult.years} 年 × {money(lastResult.salary)}/年）</span>}
              <button className="btn sm" style={{ marginLeft: 10 }} onClick={() => setLastResult(null)}>知道了</button>
            </div>
          </div>
        )}
      </div>
      {view && <PlayerModal player={view} team={null} roleLabel="自由球员" onClose={() => setView(null)} />}
    </div>
  );
}
