// 交易视图：我方 ↔ 对方（球员 + 未来选秀权），估值/劳资/冷静期校验 + 交易搜索器
import { useMemo, useState } from 'react';
import type { DraftPick, LeagueState, Player, Team } from '../engine/types';
import {
  evaluateTrade, applyTrade, tradeValue, pickValue, pickLabel, isPickSpent, teamStrength,
  payrollOf, SALARY_CAP, TAX_LINE, HARD_CAP, TRADE_DEADLINE_DAY, searchTrades, searchTradeTargets,
  teamPhase, phaseLabel, phaseValue, phasePickWeight,
  type TradeSuggestion, type TargetSuggestion,
} from '../engine/league';
import { POS_CN, money, perGameLine, ovrClass } from './format';
import { TeamLogo } from './TeamLogo';
import { PlayerFace } from './PlayerFace';
import { PlayerModal } from './PlayerModal';
import { ConfirmModal } from './ConfirmModal';
import type { GameApi } from './useGame';

export function TradeView({ api }: { api: GameApi }) {
  const l = api.league!;
  const me = l.teams[l.userTeamId];
  const others = useMemo(() => l.teams.filter((t) => t.id !== me.id), [l.teams, me.id]);
  const sortPicks = (arr: { pk: DraftPick; i: number }[]) =>
    [...arr].sort((a, b) => a.pk.year - b.pk.year || a.pk.round - b.pk.round || a.pk.f - b.pk.f);
  const [targetId, setTargetId] = useState<number>(others[0]?.id ?? -1);
  const target = l.teams.find((t) => t.id === targetId) ?? others[0];
  const [giveIds, setGiveIds] = useState<number[]>([]);
  const [wantIds, setWantIds] = useState<number[]>([]);
  const [givePicks, setGivePicks] = useState<number[]>([]);
  const [wantPicks, setWantPicks] = useState<number[]>([]);
  const [view, setView] = useState<{ p: Player; t: Team } | null>(null);
  const [searchResults, setSearchResults] = useState<TradeSuggestion[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchMsg, setSearchMsg] = useState<string | null>(null);
  const [searchMode, setSearchMode] = useState<'give' | 'want'>('give');
  const [targetResults, setTargetResults] = useState<TargetSuggestion[] | null>(null);
  const [confirmAction, setConfirmAction] = useState<{ title: string; message: string; run: () => void } | null>(null);

  const toggle = (arr: number[], id: number): number[] =>
    arr.includes(id) ? arr.filter((x) => x !== id) : arr.length >= 5 ? arr : [...arr, id];
  const togglePick = (arr: number[], idx: number): number[] =>
    arr.includes(idx) ? arr.filter((x) => x !== idx) : [...arr, idx];

  const myGive = useMemo(() => me.players.filter((p) => giveIds.includes(p.id)), [me.players, giveIds]);
  const theirGive = useMemo(() => (target ? target.players.filter((p) => wantIds.includes(p.id)) : []), [target, wantIds]);

  const mySorted = useMemo(() => [...me.players].sort((a, b) => b.ovr - a.ovr), [me.players]);
  const theirSorted = useMemo(() => (target ? [...target.players].sort((a, b) => b.ovr - a.ovr) : []), [target]);

  const pickValMap = useMemo(() => l.draftPool.map((pk) => pickValue(l, pk)), [l, l.draftPool, l.day, l.season]);
  const safePickVal = (i: number) => pickValMap[i] ?? 0;

  const myPicks = sortPicks(l.draftPool.map((pk, i) => ({ pk, i })).filter((x) => x.pk.o === me.id && !isPickSpent(l, x.pk)));
  const theirPicks = target
    ? sortPicks(l.draftPool.map((pk, i) => ({ pk, i })).filter((x) => x.pk.o === target.id && !isPickSpent(l, x.pk)))
    : [];

  const valuation = useMemo(() => {
    if ((!giveIds.length && !givePicks.length) || (!wantIds.length && !wantPicks.length) || !target) return null;
    const gv = myGive.reduce((s, p) => s + tradeValue(p), 0) + givePicks.reduce((s, i) => s + (pickValMap[i] ?? 0), 0);
    const wv = theirGive.reduce((s, p) => s + tradeValue(p), 0) + wantPicks.reduce((s, i) => s + (pickValMap[i] ?? 0), 0);
    const myPh = teamPhase(me, l), theirPh = teamPhase(target, l);
    const myPhaseVal = myGive.reduce((s, p) => s + phaseValue(p, myPh), 0)
      + givePicks.reduce((s, i) => s + (pickValMap[i] ?? 0) * phasePickWeight(myPh), 0);
    const theirPhaseVal = theirGive.reduce((s, p) => s + phaseValue(p, theirPh), 0)
      + wantPicks.reduce((s, i) => s + (pickValMap[i] ?? 0) * phasePickWeight(theirPh), 0);
    return { gv, wv, myPhaseVal, theirPhaseVal };
  }, [giveIds, givePicks, wantIds, wantPicks, target, me, l, myGive, theirGive, pickValMap]);

  const powerNow = teamStrength(me.players);
  const powerAfter = useMemo(() => {
    if (!giveIds.length && !givePicks.length) return null;
    return teamStrength([...me.players.filter((p) => !giveIds.includes(p.id)), ...theirGive]);
  }, [giveIds, givePicks.length, theirGive, me.players]);
  const targetPowerNow = target ? teamStrength(target.players) : 0;
  const targetPowerAfter = useMemo(() => {
    if (!wantIds.length && !wantPicks.length || !target) return null;
    return teamStrength([...target.players.filter((p) => !wantIds.includes(p.id)), ...myGive]);
  }, [wantIds, wantPicks.length, myGive, target]);

  const verdict = useMemo(() => {
    if ((!giveIds.length && !givePicks.length) || (!wantIds.length && !wantPicks.length) || !target) return null;
    try {
      return evaluateTrade(l, me.id, target.id, giveIds, wantIds, givePicks, wantPicks);
    } catch {
      return { accept: false, reason: '预检失败：筹码/名单状态异常' };
    }
  }, [giveIds, givePicks, wantIds, wantPicks, target, me, l]);

  const doConfirmTrade = () => {
    if (!verdict?.accept || !target) return;
    applyTrade(l, me.id, target.id, giveIds, wantIds, givePicks, wantPicks);
    setGiveIds([]);
    setWantIds([]);
    setGivePicks([]);
    setWantPicks([]);
    setSearchResults(null);
    api.tick();
  };

  const askConfirmMainTrade = () => {
    if (!verdict?.accept || !target) return;
    const outText = [...myGive.map((p) => p.name), ...givePicks.map((i) => pickLabel(l, l.draftPool[i]))].join('、');
    const inText = [...theirGive.map((p) => p.name), ...wantPicks.map((i) => pickLabel(l, l.draftPool[i]))].join('、');
    setConfirmAction({
      title: `确认与 ${target.city} ${target.name} 交易`,
      message: `送出：${outText}\n得到：${inText}`,
      run: doConfirmTrade,
    });
  };

  const runSearch = () => {
    if (searching) return;
    if (!giveIds.length && !givePicks.length) {
      setSearchMsg('先在左侧勾选至少一名球员或一枚选秀权（可以多选），再点搜索。');
      return;
    }
    setSearching(true);
    setSearchMsg(null);
    setTimeout(() => {
      try {
        const res = searchTrades(l, giveIds, givePicks, 3);
        setSearchResults(res);
        setSearchMsg(res.length
          ? `找到 ${res.length} 个可行组合（${new Set(res.map((r) => r.teamId)).size} 支球队）`
          : '没有球队愿意接受当前筹码——试试换更值钱的筹码，或勾选多几名球员。');
      } catch (e) {
        setSearchMsg(`搜索失败：${e instanceof Error ? e.message : String(e)}`);
      } finally {
        setSearching(false);
      }
    }, 10);
  };

  const applySuggestion = (s: TradeSuggestion) => {
    setTargetId(s.teamId);
    setGiveIds(s.givePids);
    setGivePicks(s.givePickIdx);
    setWantIds(s.wantPids);
    setWantPicks(s.wantPickIdx);
    setSearchResults(null);
    setSearchMsg('已填入下方筹码，核对后点「确认交易」执行。');
  };

  const executeSuggestion = (s: TradeSuggestion) => {
    const t = l.teams[s.teamId];
    setConfirmAction({
      title: `确认与 ${t?.name ?? '对方'} 交易`,
      message: s.note,
      run: () => {
        const v = evaluateTrade(l, me.id, s.teamId, s.givePids, s.wantPids, s.givePickIdx, s.wantPickIdx);
        if (!v.accept) { setSearchMsg(`该方案已不可行：${v.reason}`); setSearchResults(null); setTargetResults(null); return; }
        applyTrade(l, me.id, s.teamId, s.givePids, s.wantPids, s.givePickIdx, s.wantPickIdx);
        setSearchResults(null);
        setTargetResults(null);
        setSearchMsg(`✅ 交易完成：${s.note}`);
        setGiveIds([]); setWantIds([]); setGivePicks([]); setWantPicks([]);
        api.tick();
      },
    });
  };

  const runTargetSearch = () => {
    if (searching) return;
    if (!wantIds.length && !wantPicks.length) {
      setSearchMsg('先在右侧「我要的」里点选你想要的球员或选秀权（可多选），再点「生成报价方案」。');
      return;
    }
    setSearching(true);
    setSearchMsg(null);
    setTimeout(() => {
      try {
        const res = searchTradeTargets(l, wantIds, wantPicks, 3);
        setTargetResults(res);
        setSearchMsg(res.length
          ? `对方愿意接受 ${res.length} 种报价（${new Set(res.map((r) => r.teamId)).size} 支球队）`
          : '对方不愿意放人：他可能是非卖品，或你的筹码与身价不匹配。');
      } catch (e) {
        setSearchMsg(`搜索失败：${e instanceof Error ? e.message : String(e)}`);
      } finally {
        setSearching(false);
      }
    }, 10);
  };

  const suggestionRow = (s: TradeSuggestion, i: number) => {
    const t = l.teams[s.teamId];
    const renderChip = (team: Team, pid: number) => {
      const p = team.players.find((q) => q.id === pid);
      if (!p) return <span key={pid}>?</span>;
      return (
        <span
          key={pid}
          className="sr-player-link"
          onClick={() => setView({ p, t: team })}
          title="点击查看球员详情"
        >
          {p.name}（{POS_CN[p.pos]} · OVR {p.ovr} · {p.age}岁）
        </span>
      );
    };
    const tv = s as Partial<TargetSuggestion>;
    return (
      <div className={`search-row ${s.needsMore ? 'needs-more' : ''}`} key={`${s.teamId}-${i}`}>
        <div className="sr-head">
          <TeamLogo abbr={t.abbr} size="xs" />
          <b>{t.city} {t.name}</b>
          <span className="dim">{t.win}-{t.loss}</span>
          <span className={`chip phase-${teamPhase(t, l)} sr-phase`}>{phaseLabel(teamPhase(t, l))}</span>
          {s.needsMore && <span className="sr-tag">需追加筹码</span>}
          <span className={`sr-gain ${s.gain >= 0 ? 'good' : 'bad'}`}>
            {s.gain >= 0 ? `你赚 ${s.gain.toFixed(1)}` : `你亏 ${(-s.gain).toFixed(1)}`}
          </span>
        </div>
        <div className="sr-body">
          <span className="sr-out">
            送出 {s.givePids.map((pid) => renderChip(me, pid))}
            {s.givePickIdx.map((idx) => <span key={`gp${idx}`}>{pickLabel(l, l.draftPool[idx])}</span>)}
          </span>
          <span className="sr-arrow">⇄</span>
          <span className="sr-in">
            得到 {s.wantPids.map((pid) => renderChip(t, pid))}
            {s.wantPickIdx.map((idx) => <span key={`wp${idx}`}>{pickLabel(l, l.draftPool[idx])}</span>)}
          </span>
        </div>
        {tv.myGiveVal != null && tv.myGetVal != null && (
          <div className="sr-vals dim">
            我方折算：付出 {tv.myGiveVal.toFixed(1)} ↔ 得到 {tv.myGetVal.toFixed(1)}（净值 {s.gain >= 0 ? '+' : ''}{s.gain.toFixed(1)}）
          </div>
        )}
        <div className="sr-foot">
          <span className="dim">{s.reason}</span>
          <div className="btn-row">
            <button className="btn sm" onClick={() => applySuggestion(s)}>填入筹码</button>
            <button className="btn primary sm" onClick={() => executeSuggestion(s)}>
              {searchMode === 'want' ? '📨 发送报价' : '✓ 直接成交'}
            </button>
          </div>
        </div>
      </div>
    );
  };

  if (!target) return null;

  const offseasonWindow = l.offseason && l.offseasonStep <= 1 && (l.offseasonTradeDays ?? 0) > 0;
  if (!offseasonWindow && l.day >= TRADE_DEADLINE_DAY) {
    return (
      <div className="view">
        <div className="status-strip">
          <div className="chip strong">交易市场</div>
          <div className="chip">⏸ 交易窗口已关闭</div>
        </div>
        <div className="action-card">
          <div className="action-title">本赛季交易截止日已过（第 {TRADE_DEADLINE_DAY} 比赛日）</div>
          <div className="btn-row">
            <span className="dim">下一交易窗口：休赛期乐透抽签后 3 天，或下赛季常规赛开始后。</span>
          </div>
        </div>
      </div>
    );
  }

  const pay = payrollOf(me);
  const targetPay = payrollOf(target);
  const targetPhase = teamPhase(target, l);
  const myPhase = teamPhase(me, l);
  const payState =
    pay > HARD_CAP ? '已超 2 亿硬顶（仅可严格减薪交易）'
      : pay > TAX_LINE ? `超奢侈税线 ${money(pay - TAX_LINE)}（超奢侈税线限制）`
        : pay > SALARY_CAP ? `帽上 ${money(pay - SALARY_CAP)}`
          : `帽下空间 ${money(SALARY_CAP - pay)}`;

  const locked = new Set(l.lockedPids ?? []);
  const toggleLock = (pid: number) => {
    const cur = l.lockedPids ?? [];
    l.lockedPids = cur.includes(pid) ? cur.filter((x) => x !== pid) : [...cur, pid];
    api.tick();
  };

  const row = (p: Player, sel: boolean, onPick: () => void, team: Team) => {
    const isMine = team.id === me.id;
    const isLocked = locked.has(p.id);
    const cool = !l.offseason && (p.tradeLockUntilDay ?? 0) > l.day;
    return (
      <div className={`pick-row ${isMine ? 'has-lock' : ''} ${sel ? 'sel' : ''} ${isLocked ? 'locked' : ''}`} key={p.id}
        onClick={onPick}
        title={`OVR ${p.ovr} · ${POS_CN[p.pos]}/${POS_CN[p.secPos]} · ${p.age}岁 · 潜力 ${p.potential}星 · ${p.contractYears > 0 ? `剩${p.contractYears}年` : '无合同'}${cool ? ` · 冷静期至第${p.tradeLockUntilDay}天` : ''}`}>
        <span className="pl-face"><PlayerFace p={p} size="sm" /></span>
        <span className="pl-name" title="点击查看球员详情" onClick={(e) => { e.stopPropagation(); setView({ p, t: team }); }}>{p.name}</span>
        <span className="pl-ovr"><span className={`ovr-badge sm ${ovrClass(p.ovr)}`}>{p.ovr}</span></span>
        <span className="pl-pos">{POS_CN[p.pos]}{p.secPos && p.secPos !== p.pos ? `/${POS_CN[p.secPos]}` : ''}</span>
        <span className="pl-stats">{cool ? `冷静至第${p.tradeLockUntilDay}天` : perGameLine(p)}</span>
        <span className="pl-salary">{money(p.salary)}</span>
        <span className="pl-val">估值 {tradeValue(p).toFixed(1)}</span>
        {isMine && (
          <button
            className={`lock-btn ${isLocked ? 'on' : ''}`}
            title={isLocked ? '已锁定：不会被 AI 报价（点击解锁）' : '锁定：禁止 AI 为这名球员向你报价'}
            onClick={(e) => { e.stopPropagation(); toggleLock(p.id); }}
          >{isLocked ? '🔒' : '🔓'}</button>
        )}
      </div>
    );
  };

  const pickRow = (idx: number, sel: boolean, onPick: () => void) => {
    const pk = l.draftPool[idx];
    const f = l.teams[pk.f];
    return (
      <div className={`pick-row pick-row-slim ${sel ? 'sel' : ''}`} key={idx} onClick={onPick}
        title={`${pickLabel(l, pk)} · 原属 ${f.city} ${f.name}`}>
        <span className="pl-ico">{pk.round === 1 ? '🎓' : '🎫'}</span>
        <span className="pl-name">{pickLabel(l, pk)}</span>
        <span className="pl-pos dim">{f.win}-{f.loss}</span>
        <span className="pl-stats dim">{pk.round === 1 ? '首轮' : '次轮'}</span>
        <span className="pl-salary" />
        <span className="pl-val">估值 {safePickVal(idx).toFixed(1)}</span>
      </div>
    );
  };

  const delta = (a: number, b: number | null) =>
    b == null ? '' : `（${b >= a ? '▲' : '▼'} ${Math.abs(Math.round(b - a))}）`;

  return (
    <div className="view">
      <div className="status-strip">
        <div className="chip strong">交易市场</div>
        <div className="chip">我方工资单 {money(pay)}：{payState}</div>
        <div className="chip">对方工资单 {money(targetPay)}</div>
        <div className="chip">{target.abbr} 战绩 {target.win}-{target.loss}</div>
        <div className={`chip phase-${targetPhase}`}>
          {target.abbr} 定位：{phaseLabel(targetPhase)}
        </div>
        {offseasonWindow && (
          <div className="chip strong">🔁 休赛期交易窗口（剩 {l.offseasonTradeDays} 天）</div>
        )}
        <div className={`chip phase-${myPhase}`}>我方定位：{phaseLabel(myPhase)}</div>
      </div>

      <div className="trade-targets">
        <label className="dim">选择目标球队：</label>
        <TeamLogo abbr={target.abbr} size="sm" />
        <select value={target.id} onChange={(e) => { setTargetId(Number(e.target.value)); setWantIds([]); setWantPicks([]); }}>
          {others.map((t) => (
            <option key={t.id} value={t.id}>
              {t.city} {t.name}（{t.win}-{t.loss}）
            </option>
          ))}
        </select>
        {pay > TAX_LINE && <span className="warn-text">⚠️ 已超奢侈税线：成交后工资单不得增加</span>}
        {targetPay > TAX_LINE && <span className="warn-text">⚠️ 对方超税线：成交后对方工资单不得增加</span>}
      </div>

      <div className="trade-grid">
        <div className="trade-col">
          <div className="col-head">
            <span className="strong">我送出的（{myGive.length} 人{givePicks.length ? ` + ${givePicks.length} 签` : ''}）</span>
          </div>
          <div className="pick-list">
            {mySorted.map((p) =>
              row(p, giveIds.includes(p.id), () => { setGiveIds(toggle(giveIds, p.id)); }, me)
            )}
          </div>
          {myPicks.length > 0 && (
            <div className="pick-list picks">
              <div className="col-sub">🎓 我的选秀权（未来 3 年）</div>
              {myPicks.map(({ i }) => pickRow(i, givePicks.includes(i), () => { setGivePicks(togglePick(givePicks, i)); }))}
            </div>
          )}
          <div className="power-line">
            我方战力 {powerNow} → {powerAfter == null ? '…' : powerAfter}{delta(powerNow, powerAfter)}
          </div>
        </div>

        <div className="trade-col">
          <div className="col-head">
            <span className="strong">我要的（{theirGive.length} 人{wantPicks.length ? ` + ${wantPicks.length} 签` : ''}）· <TeamLogo abbr={target.abbr} size="xs" />{target.abbr}</span>
            <span className="dim">按 {phaseLabel(targetPhase)} 定位估值</span>
          </div>
          <div className="pick-list">
            {theirSorted.map((p) =>
              row(p, wantIds.includes(p.id), () => { setWantIds(toggle(wantIds, p.id)); }, target)
            )}
          </div>
          {theirPicks.length > 0 && (
            <div className="pick-list picks">
              <div className="col-sub">🎓 {target.abbr} 持有的选秀权</div>
              {theirPicks.map(({ i }) => pickRow(i, wantPicks.includes(i), () => { setWantPicks(togglePick(wantPicks, i)); }))}
            </div>
          )}
          <div className="power-line">
            {target.abbr} 战力 {targetPowerNow} → {targetPowerAfter == null ? '…' : targetPowerAfter}{delta(targetPowerNow, targetPowerAfter)}
          </div>
        </div>
      </div>

      <div className="trade-bar">
        <div className="trade-summary">
          {(myGive.length > 0 || givePicks.length > 0) && (theirGive.length > 0 || wantPicks.length > 0) && (
            <span>
              送出 <b>{[...myGive.map((p) => p.name), ...givePicks.map((i) => pickLabel(l, l.draftPool[i]))].join('、') || '…'}</b>
              换取 <b>{[...theirGive.map((p) => p.name), ...wantPicks.map((i) => pickLabel(l, l.draftPool[i]))].join('、') || '…'}</b>
              {valuation && (
                <>
                  （市场估值 {valuation.gv.toFixed(1)} ↔ {valuation.wv.toFixed(1)}
                  ；我方折算 {valuation.myPhaseVal.toFixed(1)} ↔ 对方折算 {valuation.theirPhaseVal.toFixed(1)}）
                </>
              )}
            </span>
          )}
        </div>
        <div className="btn-row">
          <button className="btn primary" disabled={!verdict?.accept} onClick={askConfirmMainTrade}>
            ✓ 确认交易
          </button>
        </div>
        {verdict && (
          <div className={`verdict ${verdict.accept ? 'ok' : 'no'}`}>
            {verdict.accept ? '✅ ' : '❌ '}{verdict.reason}
          </div>
        )}
      </div>

      <div className="action-card trade-search">
        <div className="action-title">🔍 交易搜索器</div>
        <div className="tabs small" style={{ marginBottom: 8 }}>
          <button className={`tab ${searchMode === 'give' ? 'on' : ''}`}
            onClick={() => { setSearchMode('give'); setSearchMsg(null); }}>
            ① 我出筹码 → 各队给什么
          </button>
          <button className={`tab ${searchMode === 'want' ? 'on' : ''}`}
            onClick={() => { setSearchMode('want'); setSearchMsg(null); }}>
            ② 我想要谁 → 算我要付什么
          </button>
        </div>
        {searchMode === 'give' ? (
          <div className="btn-row">
            <button className="btn primary" disabled={searching} onClick={runSearch}>
              {searching ? '⏳ 搜索中…' : '🔍 搜索可行交易'}
            </button>
            <span className="dim">当前筹码：{giveIds.length} 名球员 + {givePicks.length} 枚签</span>
            {searchResults && <button className="btn sm" onClick={() => setSearchResults(null)}>清空结果</button>}
          </div>
        ) : (
          <div className="btn-row">
            <button className="btn primary" disabled={searching} onClick={runTargetSearch}>
              {searching ? '⏳ 计算中…' : '🎯 生成报价方案'}
            </button>
            <span className="dim">目标：{wantIds.length} 名球员 + {wantPicks.length} 枚签</span>
            {targetResults && <button className="btn sm" onClick={() => setTargetResults(null)}>清空结果</button>}
          </div>
        )}
        {searchMsg && (
          <div className={`verdict ${(searchMode === 'give' ? searchResults?.length : targetResults?.length) ? 'ok' : 'no'}`}>
            {searchMsg}
          </div>
        )}
        {searchMode === 'give' && searchResults && searchResults.length > 0 && (() => {
          const direct = searchResults.filter((s) => !s.needsMore);
          const upgrade = searchResults.filter((s) => s.needsMore);
          return (
            <div className="search-list">
              {direct.length > 0 && <div className="sr-group">✓ 用当前筹码即可成交（{direct.length} 条）</div>}
              {direct.map(suggestionRow)}
              {upgrade.length > 0 && <div className="sr-group warn">⚠ 对方还想多要人（{upgrade.length} 条）</div>}
              {upgrade.map(suggestionRow)}
            </div>
          );
        })()}
        {searchMode === 'want' && targetResults && targetResults.length > 0 && (
          <div className="search-list">
            <div className="sr-group">✅ 对方愿意接受这些报价（{targetResults.length} 条）</div>
            {targetResults.map(suggestionRow)}
          </div>
        )}
      </div>

      {confirmAction && (
        <ConfirmModal
          title={confirmAction.title}
          message={confirmAction.message}
          confirmText="确认成交"
          onCancel={() => setConfirmAction(null)}
          onConfirm={() => {
            const fn = confirmAction.run;
            setConfirmAction(null);
            fn();
          }}
        />
      )}
      {view && <PlayerModal player={view.p} team={view.t} onClose={() => setView(null)} />}
    </div>
  );
}

export type { Player };
