// 休赛期视图：3 步引导 / 到期合同处理 / 乐透抽签 / 选秀筛选 / 7天自由市场 / 开季前裁员
import { useMemo, useState } from 'react';
import type { Player, Pos, Team } from '../engine/types';
import {
  MIN_SALARY, MID_LEVEL, askFor, payrollOf, settleFreeAgency,
  simulateOffseasonAI, simulateAIOffseasonTrades, finishOffseason, cutPlayer,
  draftPickAuto, draftPickUser, draftComplete, draftIsUserTurn, draftRemaining, draftFastToUserPick,
  resolveUserExpiring, resolveAllUserExpiring,
  type FaResult,
} from '../engine/offseason';
import { SALARY_CAP, TAX_LINE, ROSTER_MAX } from '../engine/league';
import { TEAM_STYLES, COACH_STYLES, applyTeamStyle, applyCoachStyle, heightLabel, weightLabel, wingspanLabel, scoutedOvrRange } from '../engine/gen';
import { money, ovrClass, POS_CN } from './format';
import { PlayerFace } from './PlayerFace';
import { PlayerModal } from './PlayerModal';
import { ConfirmModal } from './ConfirmModal';
import { TeamLogo } from './TeamLogo';
import { TradeOffersPanel } from './TradeOffersPanel';
import { TradeView } from './TradeView';
import type { GameApi } from './useGame';

const POS_LIST: Pos[] = ['PG', 'SG', 'SF', 'PF', 'C'];

export function OffseasonView({ api, onFinished }: { api: GameApi; onFinished: () => void }) {
  const l = api.league!;
  const me = l.teams[l.userTeamId];
  const [lastResults, setLastResults] = useState<FaResult[] | null>(null);
  const [step2SettledDone, setStep2SettledDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<{ p: Player; t: Team | null; role?: string } | null>(null);
  const [confirmCut, setConfirmCut] = useState<Player | null>(null);
  const [confirmFinishOver, setConfirmFinishOver] = useState(false);
  const [showNews, setShowNews] = useState(false);

  const payroll = payrollOf(me);
  const overCap = payroll > SALARY_CAP;
  const overTax = payroll > TAX_LINE;
  const rosterFull = me.players.length >= ROSTER_MAX;
  const step = l.offseasonStep;
  const faDay = l.faDay ?? 1;
  const draft = l.draft;
  const expiring = l.userExpiring ?? [];

  const enterMarket = () => {
    if (expiring.length) resolveAllUserExpiring(l, 'auto');
    l.offseasonStep = 2;
    setStep2SettledDone(false);
    api.tick();
  };

  // 选秀操作 + 筛选
  const [pendingRookie, setPendingRookie] = useState<Player | null>(null);
  const [draftMsg, setDraftMsg] = useState<string | null>(null);
  const [draftPos, setDraftPos] = useState<Pos | 'ALL'>('ALL');
  const [showOffseasonTrade, setShowOffseasonTrade] = useState(false);
  // 自由市场筛选
  const [faPos, setFaPos] = useState<Pos | 'ALL'>('ALL');
  const [faQuery, setFaQuery] = useState('');

  const finishDraftIfDone = () => {
    if (l.draft && l.draft.next >= l.draft.order.length) draftComplete(l);
  };
  const draftAutoOne = () => {
    draftPickAuto(l);
    finishDraftIfDone();
    api.tick();
  };
  const draftFastToMine = () => {
    const steps = draftFastToUserPick(l);
    finishDraftIfDone();
    setPendingRookie(null);
    setDraftMsg(steps > 0
      ? `已快进 ${steps} 个 AI 签位${draftIsUserTurn(l) ? '，轮到你的签了！' : '（选秀已结束）'}`
      : (draftIsUserTurn(l) ? '已经轮到你的签了' : '没有你的签位了'));
    api.tick();
  };
  const draftUserAuto = () => {
    const d = l.draft;
    if (d && draftIsUserTurn(l)) {
      const best = [...d.class].sort((a, b) => b.ovr - a.ovr)[0];
      if (best) draftPickUser(l, best.id);
    }
    finishDraftIfDone();
    setPendingRookie(null);
    api.tick();
  };
  const draftUserPick = (pid: number) => {
    draftPickUser(l, pid);
    finishDraftIfDone();
    setPendingRookie(null);
    setDraftMsg(null);
    api.tick();
  };
  const draftAll = () => {
    draftComplete(l);
    setPendingRookie(null);
    api.tick();
  };

  // 7 天自由市场结算（第 7 天保留结算摘要，点击后再进第 3 步）
  const settleDay = () => {
    if (busy) return;
    setBusy(true);
    setTimeout(() => {
      try {
        const results = settleFreeAgency(l, l.faOffers ?? []);
        setLastResults((prev) => [...(prev ?? []), ...results]);
        l.faOffers = [];
        if (faDay >= 7) {
          simulateOffseasonAI(l);
          simulateAIOffseasonTrades(l);
          setStep2SettledDone(true);
        } else {
          l.faDay = faDay + 1;
        }
        api.tick();
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    }, 10);
  };

  const skipRemainingMarket = () => {
    if (busy) return;
    setBusy(true);
    setTimeout(() => {
      try {
        l.faOffers = [];
        simulateOffseasonAI(l);
        simulateAIOffseasonTrades(l);
        l.offseasonStep = 3;
        setStep2SettledDone(false);
        api.tick();
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    }, 10);
  };

  const proceedToStep3 = () => {
    l.offseasonStep = 3;
    setStep2SettledDone(false);
    api.tick();
  };

  const runFinish = () => {
    if (busy) return;
    setBusy(true);
    setTimeout(() => {
      try {
        finishOffseason(l);
        api.tick();
        onFinished();
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    }, 10);
  };

  const handleFinishClick = () => {
    if (me.players.length > 15) {
      setConfirmFinishOver(true);
      return;
    }
    runFinish();
  };

  const executeCut = (pid: number) => {
    const p = me.players.find((x) => x.id === pid);
    const ok = cutPlayer(l, pid);
    if (!ok) {
      setErr(p ? `无法裁掉 ${p.name}：球队每个位置至少需保留 1 人` : '无法裁掉该球员');
    } else {
      setErr(null);
      api.tick();
    }
  };

  const chooseTeamStyle = (id: string) => {
    applyTeamStyle(l, id as 'youth' | 'star');
    api.tick();
  };
  const chooseCoachStyle = (id: string) => {
    applyCoachStyle(l, id as 'iron' | 'locker' | 'brand');
    api.tick();
  };

  const toggleOffer = (pid: number) => {
    const cur = l.faOffers ?? [];
    const idx = cur.findIndex((o) => o.pid === pid);
    if (idx >= 0) {
      l.faOffers = cur.filter((o) => o.pid !== pid);
    } else {
      if (cur.length >= 3) return;
      const p = l.freeAgents.find((x) => x.id === pid);
      if (p) l.faOffers = [...cur, { pid, years: 1, salary: askFor(p) }];
    }
    api.tick();
  };

  const setOffer = (pid: number, patch: Partial<{ years: number; salary: number }>) => {
    l.faOffers = (l.faOffers ?? []).map((o) => (o.pid === pid ? { ...o, ...patch } : o));
    api.tick();
  };

  const faSorted = useMemo(() => {
    const q = faQuery.trim().toLowerCase();
    return [...l.freeAgents]
      .filter((p) => {
        if (faPos !== 'ALL' && p.pos !== faPos && p.secPos !== faPos) return false;
        if (q && !p.name.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => b.ovr - a.ovr);
  }, [l.freeAgents, l.freeAgents.length, faPos, faQuery]);

  const draftPoolSorted = useMemo(() => {
    if (!draft) return [];
    return [...draft.class]
      .filter((p) => draftPos === 'ALL' || p.pos === draftPos || p.secPos === draftPos)
      .sort((a, b) => b.ovr - a.ovr || a.id - b.id);
  }, [draft, draft?.class.length, draft?.next, draftPos]);

  const curPick = draft ? draftRemaining(l).current : null;
  const userTurn = draftIsUserTurn(l);
  const myDraftPicksLeft = draft
    ? draft.order.slice(draft.next).filter((pk) => pk.o === l.userTeamId).length
    : 0;
  const posNeedCounts = useMemo(() => {
    const c: Record<Pos, number> = { PG: 0, SG: 0, SF: 0, PF: 0, C: 0 };
    for (const p of me.players) c[p.pos]++;
    return c;
  }, [me.players, me.players.length]);

  const stepNum = step >= 3 ? 3 : step === 2 ? 2 : 1;

  return (
    <div className="view offseason-view">
      <div className="offseason-stepper">
        <div className={`os-step ${stepNum === 1 ? 'on' : stepNum > 1 ? 'done' : ''}`}>① 续约 · 抽签 · 选秀</div>
        <div className="os-sep">›</div>
        <div className={`os-step ${stepNum === 2 ? 'on' : stepNum > 2 ? 'done' : ''}`}>② 7 天自由市场</div>
        <div className="os-sep">›</div>
        <div className={`os-step ${stepNum === 3 ? 'on' : ''}`}>③ 裁员定型 · 风格与开季</div>
      </div>

      <div className="status-strip">
        <div className="chip">休赛期 · {l.season} 赛季结束</div>
        <div className="chip strong">{me.city} {me.name}</div>
        <div className="chip">
          💵 工资单 {money(payroll)} · 剩余空间 {money(Math.max(0, SALARY_CAP - payroll))} / 帽 {money(SALARY_CAP)}
          {(me.deadCap || 0) > 0 && `（含死钱 ${money(me.deadCap!)}）`}
        </div>
        <div className="chip">
          {overTax && <span className="warn-text">已超奢侈税线 {money(TAX_LINE)}（仅可底薪补人）</span>}
          {!overTax && overCap && <span className="warn-text">超帽（可签底薪或中产 ≤{money(MID_LEVEL)}）</span>}
        </div>
        <div className="chip">自由市场 {l.freeAgents.length} 人</div>
      </div>
      {err && <div className="err-banner" onClick={() => setErr(null)}>⚠️ {err}（点击关闭）</div>}

      {step <= 1 && (
        <div className="action-card">
          <div className="action-title">📋 休赛期流程（第 {l.season + 1} 赛季筹备）</div>

          {expiring.length > 0 && (
            <div className="expiring-panel">
              <div className="card-head">
                <div className="sec-title" style={{ margin: 0 }}>📄 我队到期合同处理（{expiring.length} 人待定）</div>
                <button className="btn sm primary" onClick={() => { resolveAllUserExpiring(l, 'auto'); api.tick(); }}>
                  ⚡ 按推荐自动处理
                </button>
              </div>
              <div className="mini-list" style={{ marginTop: 8 }}>
                {expiring.map((p) => (
                  <div className="my-row" key={p.id}>
                    <span className={`ovr-badge sm ${ovrClass(p.ovr)}`}>{p.ovr}</span>
                    <span className="fa-name clickable" onClick={() => setView({ p, t: null, role: '到期球员' })}>{p.name}</span>
                    <span className="fa-pos">{POS_CN[p.pos]}/{POS_CN[p.secPos]} · {p.age}岁 · 潜{p.potential}星</span>
                    <span className="fa-salary">推荐 {p.contractYears}年 × {money(p.salary)}</span>
                    <div className="btn-row">
                      <button
                        className="btn primary sm"
                        disabled={me.players.length >= ROSTER_MAX}
                        onClick={() => {
                          const r = resolveUserExpiring(l, p.id, true);
                          if (!r.ok) setErr(r.note);
                          api.tick();
                        }}
                      >✓ 续约</button>
                      <button
                        className="btn sm"
                        onClick={() => { resolveUserExpiring(l, p.id, false); api.tick(); }}
                      >放走</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {draft && (
            <div className="draft-panel">
              {l.lottery && l.lottery.year === draft.year && (
                <div className="lottery-panel">
                  <div className="sec-title">🎲 {l.lottery.year} 年乐透抽签结果（14 支乐透队）</div>
                  <div className="lottery-grid">
                    {l.lottery.order.slice(0, 14).map((tid, i) => {
                      const t = l.teams[tid];
                      const odd = l.lottery!.odds[i] ?? 0;
                      const isTop4 = i < 4;
                      const pk = l.draftPool.find((x) => x.year === l.lottery!.year && x.round === 1 && x.f === tid);
                      const owner = pk ? l.teams[pk.o] : null;
                      const isMine = pk ? pk.o === l.userTeamId : tid === l.userTeamId;
                      const moved = !!owner && owner.id !== tid;
                      return (
                        <div className={`lottery-row ${isTop4 ? 'top4' : ''} ${isMine ? 'mine' : ''}`} key={tid}
                          title={`${t.city} ${t.name} · 抽前状元概率 ${(odd * 100).toFixed(1)}%`}>
                          <span className="lo-pick">{i + 1}</span>
                          <TeamLogo abbr={t.abbr} size="xs" />
                          <span className="lo-team">{t.abbr}{isMine ? ' ★' : ''}</span>
                          <span className={`lo-owner ${moved ? 'moved' : ''}`}>
                            {moved ? `原属 ${t.abbr} → 现属 ${owner!.abbr}` : `原属 ${t.abbr} · 现属 ${t.abbr}`}
                          </span>
                          <span className="lo-odds">
                            <span className="lo-bar" style={{ width: `${Math.min(100, (odd / 0.14) * 100)}%` }} />
                            <span className="lo-odd-text">{(odd * 100).toFixed(1)}%</span>
                          </span>
                          <span className="lo-record">{t.win}-{t.loss}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="sec-title">
                🎓 {draft.year} 年选秀大会（共 {draft.order.length} 签：30 首轮 + 30 次轮 · 池内剩余 {draft.class.length} 人 · 我队还剩 {myDraftPicksLeft} 签）
              </div>
              <div className="draft-status">
                {curPick
                  ? `当前第 ${draft.next + 1} 顺位（${curPick.round === 1 ? '首轮' : '次轮'}）· ${l.teams[curPick.o] ? `${l.teams[curPick.o].city} ${l.teams[curPick.o].name}` : '?'}${curPick.f !== curPick.o ? `（持有 ${l.teams[curPick.f].abbr} 的签）` : ''}`
                  : '全部签已处理'}
              </div>
              {userTurn ? (
                <>
                  <div className="btn-row" style={{ flexWrap: 'wrap', gap: 6 }}>
                    <button className="btn sm" onClick={draftUserAuto}>🤖 AI 代选</button>
                    <span className="dim">队内位置人数：{POS_LIST.map((pos) => `${POS_CN[pos]} ${posNeedCounts[pos]}`).join(' · ')}</span>
                  </div>
                  <div className="filter-bar" style={{ marginTop: 8 }}>
                    {(['ALL', ...POS_LIST] as const).map((k) => (
                      <button key={k} className={`chip-btn ${draftPos === k ? 'on' : ''}`} onClick={() => setDraftPos(k)}>
                        {k === 'ALL' ? '全部' : POS_CN[k]}
                      </button>
                    ))}
                  </div>
                  {pendingRookie && (
                    <div className="draft-confirm">
                      <div className="dc-head">
                        <PlayerFace p={pendingRookie} size="sm" />
                        <span className={`ovr-badge ${ovrClass(pendingRookie.ovr)}`}>{pendingRookie.ovr}</span>
                        <div className="dc-info">
                          <div className="dc-name clickable" onClick={() => setView({ p: pendingRookie, t: null, role: '新秀' })}>
                            {pendingRookie.name} <span className="dim">（点击看全部技能）</span>
                          </div>
                          <div className="dc-meta">
                            {POS_CN[pendingRookie.pos]}/{POS_CN[pendingRookie.secPos]} · {pendingRookie.age}岁 · 潜力 {pendingRookie.potential} 星
                            {' · '}{heightLabel(pendingRookie.height)}
                            {pendingRookie.weight ? ` · ${weightLabel(pendingRookie.weight)}` : ''}
                            {pendingRookie.wingspan ? ` · 臂展 ${wingspanLabel(pendingRookie.wingspan)}` : ''}
                            {` · ${pendingRookie.nation}`}
                          </div>
                          <div className="dc-skills">
                            三分 {pendingRookie.skills.three} · 篮下 {pendingRookie.skills.layup} · 控球 {pendingRookie.skills.handle}
                            {' · '}外线防守 {pendingRookie.skills.perimeter} · 篮板 {pendingRookie.skills.dr} · 速度 {pendingRookie.skills.speed}
                          </div>
                        </div>
                        <div className="btn-row">
                          <button className="btn primary" onClick={() => draftUserPick(pendingRookie.id)}>✓ 确认选中</button>
                          <button className="btn" onClick={() => setPendingRookie(null)}>取消</button>
                        </div>
                      </div>
                    </div>
                  )}
                  <div className="draft-pool">
                    {draftPoolSorted.map((p) => {
                      const sc = scoutedOvrRange(l.seed + l.season, p);
                      return (
                        <button key={p.id} className={`draft-pick-card ${pendingRookie?.id === p.id ? 'pending' : ''}`}
                          onClick={() => setPendingRookie(p)}
                          title={`${POS_CN[p.pos]} · ${p.age}岁 · 潜 ${p.potential}星 · 球探估测 ${sc.lo}-${sc.hi}`}>
                          <PlayerFace p={p} size="xs" />
                          <span className={`ovr-badge sm ${ovrClass(p.ovr)}`}>{p.ovr}</span>
                          <span className="dp-name">{p.name}</span>
                          <span className="dp-pos">{POS_CN[p.pos]} · {p.age}岁 ★{p.potential}</span>
                          <span className="dp-nation">{p.nation}</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="btn-row">
                  <button className="btn primary" onClick={draftFastToMine}>⏩ 快进到我的选秀</button>
                  <button className="btn" onClick={draftAutoOne}>▶ 进行下一签</button>
                  <button className="btn" onClick={draftAll}>⏩⏩ 自动完成全部选秀</button>
                </div>
              )}
              {draftMsg && <div className="verdict ok" style={{ marginTop: 6 }}>{draftMsg}</div>}
            </div>
          )}

          {l.offseasonTradeDays > 0 && (
            <div className="offseason-trade-box">
              <div className="action-title">
                🔁 休赛期交易窗口（乐透抽签后 {l.offseasonTradeDays} 天）
              </div>
              <div className="btn-row" style={{ marginBottom: 8 }}>
                <button className="btn" onClick={() => setShowOffseasonTrade((v) => !v)}>
                  {showOffseasonTrade ? '收起交易面板' : '展开交易面板'}
                </button>
                <button className="btn sm" onClick={() => { l.offseasonTradeDays = Math.max(0, l.offseasonTradeDays - 1); api.tick(); }}>
                  结束一天（剩 {Math.max(0, l.offseasonTradeDays - 1)} 天）
                </button>
              </div>
              {showOffseasonTrade && (
                <div className="offseason-trade-inner">
                  <TradeView api={api} />
                </div>
              )}
            </div>
          )}

          <div className="btn-row" style={{ justifyContent: 'space-between', marginTop: 8 }}>
            <button className="btn sm" onClick={() => setShowNews((v) => !v)}>
              {showNews ? '收起退役与到期动态 ▲' : `查看退役与到期动态 (${l.news.length}) ▼`}
            </button>
            <button className="btn primary" disabled={!!draft} onClick={enterMarket}>💰 进入自由市场 →</button>
          </div>
          {showNews && <NewsList l={l} />}
        </div>
      )}

      {step === 2 && (
        <>
          <div className="action-card">
            <div className="action-title">
              🧩 我的阵容（{me.players.length}/{ROSTER_MAX}）· {step2SettledDone ? '自由市场已结束（第 7 天结算结果）' : `自由市场第 ${faDay}/7 天`}
            </div>
            {overTax
              ? <div className="warn-text" style={{ marginBottom: 6 }}>⚠️ 已超奢侈税线：仅可签底薪（≤{money(MIN_SALARY)}）。</div>
              : overCap && <div className="warn-text" style={{ marginBottom: 6 }}>⚠️ 超薪金空间：可签底薪 ≤{money(MIN_SALARY)} 或中产 ≤{money(MID_LEVEL)}（每季 1 次{l.midUsed[me.id] ? '，已用' : ''}）。</div>}
            <div className="mini-list">
              {me.players.map((p) => (
                <div className="my-row" key={p.id}>
                  <span className={`ovr-badge sm ${ovrClass(p.ovr)}`}>{p.ovr}</span>
                  <span className="fa-name clickable" onClick={() => setView({ p, t: me })}>{p.name}</span>
                  <span className="fa-pos">{POS_CN[p.pos]}/{POS_CN[p.secPos]} · {p.age}岁 · NBA第{p.exp}年</span>
                  <span className="fa-salary">{p.salary > 0 ? `${money(p.salary)}/年` : '自由'}</span>
                  <span className="fa-remain">{p.contractYears > 0 ? `剩 ${p.contractYears} 年` : ''}</span>
                  <button className="btn danger sm" onClick={() => setConfirmCut(p)} title="裁掉球员（有薪水将计入 50% 当季死钱）">✂️ 裁</button>
                </div>
              ))}
            </div>
            {lastResults && lastResults.length > 0 && (
              <div className="settle-summary">
                <div className="sec-title">📝 第 {step2SettledDone ? 7 : Math.max(1, faDay - 1)} 天结算 · 你的报价结果</div>
                {lastResults.slice(-12).map((r, idx) => (
                  <div key={`${r.pid}-${idx}`} className={`settle-item ${r.ok && r.won ? 'ok' : 'no'}`}>
                    <span>{r.ok && r.won ? '✅' : '❌'} {r.name}：{r.note}</span>
                    {r.ok && r.won && <span>（{r.years} 年 × {money(r.salary)}/年）</span>}
                  </div>
                ))}
              </div>
            )}
            {step2SettledDone && (
              <div className="btn-row" style={{ marginTop: 10, justifyContent: 'flex-end' }}>
                <button className="btn primary" onClick={proceedToStep3}>进入新季准备 →</button>
              </div>
            )}
          </div>

          {!step2SettledDone && (
            <div className="action-card">
              <div className="card-head">
                <div className="action-title">💼 自由球员市场（今日可报价 {Math.max(0, 3 - (l.faOffers?.length ?? 0))} 份 · {faDay}/7 天）</div>
              </div>
              <div className="filter-bar">
                <input
                  className="filter-input"
                  type="text"
                  value={faQuery}
                  onChange={(e) => setFaQuery(e.target.value)}
                  placeholder="搜索球员姓名…"
                />
                {(['ALL', ...POS_LIST] as const).map((k) => (
                  <button key={k} className={`chip-btn ${faPos === k ? 'on' : ''}`} onClick={() => setFaPos(k)}>
                    {k === 'ALL' ? '全部' : POS_CN[k]}
                  </button>
                ))}
              </div>
              <div className="fa-table">
                {faSorted.map((p) => {
                  const off = (l.faOffers ?? []).find((o) => o.pid === p.id);
                  return (
                    <div key={p.id} className={`fa-row ${off ? 'offered' : ''}`}>
                      <PlayerFace p={p} size="xs" />
                      <span className={`ovr-badge sm ${ovrClass(p.ovr)}`}>{p.ovr}</span>
                      <span className="fa-name clickable" onClick={() => setView({ p, t: null, role: '自由球员' })}>{p.name}</span>
                      <span className="fa-pos">{POS_CN[p.pos]}/{POS_CN[p.secPos]}</span>
                      <span className="fa-age">{p.age}岁{p.nation !== '美国' ? ` · ${p.nation}` : ''}</span>
                      <span className="fa-pot">潜 {p.potential}星</span>
                      <span className="fa-career">{p.career.gp > 0 ? `生涯 ${p.career.gp} 场` : '新人'}</span>
                      <span className="fa-ask">要价 {money(askFor(p))}</span>
                      {off && <span className="offer-tag">{off.years}年×{money(off.salary)}</span>}
                      <button
                        className={`btn ${off ? 'danger' : 'primary'} sm`}
                        disabled={rosterFull && !off}
                        onClick={() => toggleOffer(p.id)}
                      >
                        {off ? '撤回报价' : '🤝 报价'}
                      </button>
                    </div>
                  );
                })}
                {faSorted.length === 0 && <div className="hint">没有符合条件的自由球员</div>}
              </div>

              {(l.faOffers ?? []).length > 0 && (
                <div className="offer-panel">
                  <div className="sec-title">📋 今日报价清单（{l.faOffers!.length}/3）</div>
                  {l.faOffers!.map(({ pid, years, salary }) => {
                    const p = l.freeAgents.find((x) => x.id === pid);
                    if (!p) return null;
                    const ask = askFor(p);
                    const floor85 = Math.max(250, Math.ceil((ask * 0.85) / 10) * 10);
                    return (
                      <div className="offer-item" key={pid}>
                        <span className="fa-name">{p.name} <span className={`ovr-badge sm ${ovrClass(p.ovr)}`}>{p.ovr}</span></span>
                        <span className="years-chips">
                          {[1, 2, 3, 4].map((y) => (
                            <button key={y} className={`chip-btn ${y === years ? 'on' : ''}`} onClick={() => setOffer(pid, { years: y })}>{y}年</button>
                          ))}
                        </span>
                        <span className="salary-stepper">
                          <button className="btn sm" onClick={() => setOffer(pid, { salary: Math.max(250, salary - 100) })}>−100</button>
                          <input
                            className="salary-num-input"
                            type="number"
                            min={250}
                            max={4200}
                            step={50}
                            value={salary}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (!Number.isNaN(v)) setOffer(pid, { salary: Math.max(250, Math.min(4200, v)) });
                            }}
                          />
                          <span className="dim">万/年</span>
                          <button className="btn sm" onClick={() => setOffer(pid, { salary: Math.min(4200, salary + 100) })}>+100</button>
                          <button className="btn sm" onClick={() => setOffer(pid, { salary: floor85 })}>85%底线</button>
                          <button className="btn sm" onClick={() => setOffer(pid, { salary: ask })}>按要价</button>
                          {!overTax && !l.midUsed[me.id] && (
                            <button className="btn sm" onClick={() => setOffer(pid, { salary: MID_LEVEL })}>中产</button>
                          )}
                          <button className="btn sm" onClick={() => setOffer(pid, { salary: MIN_SALARY })}>底薪</button>
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="offer-bar">
                <div className="offer-summary">
                  我的阵容 {me.players.length}/{ROSTER_MAX} · 今日报价 {l.faOffers?.length ?? 0}/3
                  {overCap && !overTax && <span className="warn-text"> 超帽（可用底薪或中产）</span>}
                  {overTax && <span className="warn-text"> 超税线（仅底薪）</span>}
                </div>
                <div className="btn-row">
                  <button className="btn" disabled={busy} onClick={skipRemainingMarket}>跳过自由市场 ›</button>
                  <button className="btn primary" disabled={busy} onClick={settleDay}>
                    {faDay >= 7 ? '💰 第 7 天 · 结算并完成市场' : `📮 结束第 ${faDay} 天`}
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {step >= 3 && (
        <div className="action-card">
          <div className="action-title">📰 新季准备 · 休赛期总结与风格设定</div>
          <TradeOffersPanel l={l} onAction={() => api.tick()} heading="📨 休赛期 AI 交易报价" />

          {me.players.length > 15 && (
            <div className="trim-panel">
              <div className="warn-text" style={{ marginBottom: 6 }}>
                ⚠️ 当前阵容 {me.players.length} 人（开季上限 15 人，还需裁掉 {me.players.length - 15} 人；不手动裁人将在开季时自动裁掉冗余位置最弱者）
              </div>
              <div className="mini-list">
                {[...me.players].sort((a, b) => a.ovr - b.ovr).map((p) => (
                  <div className="my-row" key={p.id}>
                    <span className={`ovr-badge sm ${ovrClass(p.ovr)}`}>{p.ovr}</span>
                    <span className="fa-name clickable" onClick={() => setView({ p, t: me })}>{p.name}</span>
                    <span className="fa-pos">{POS_CN[p.pos]} · {p.age}岁</span>
                    <span className="fa-salary">{money(p.salary)}/年</span>
                    <button className="btn danger sm" onClick={() => setConfirmCut(p)}>✂️ 裁</button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="offseason-report">
            <NewsList l={l} />
          </div>
          <div className="sec-title" style={{ marginTop: 12 }}>🎨 下赛季球队风格</div>
          <div className="style-grid">
            {TEAM_STYLES.map((s) => (
              <button key={s.id} className={`style-card ${me.style === s.id ? 'on' : ''}`} onClick={() => chooseTeamStyle(s.id)}>
                <span className="sc-icon">{s.icon}</span>
                <span className="sc-name">{s.name}</span>
                <span className="sc-desc">{s.desc}</span>
              </button>
            ))}
          </div>
          <div className="sec-title" style={{ marginTop: 8 }}>🧭 执教风格</div>
          <div className="style-grid">
            {COACH_STYLES.map((s) => (
              <button key={s.id} className={`style-card ${me.coachStyle === s.id ? 'on' : ''}`} onClick={() => chooseCoachStyle(s.id)}>
                <span className="sc-icon">{s.icon}</span>
                <span className="sc-name">{s.name}</span>
                <span className="sc-desc">{s.desc}</span>
              </button>
            ))}
          </div>
          <div className="btn-row" style={{ marginTop: 10 }}>
            <button className="btn primary" disabled={busy} onClick={handleFinishClick}>🏀 开始新赛季（{l.year + 1}）</button>
          </div>
        </div>
      )}

      {confirmCut && (
        <ConfirmModal
          title="确认裁掉球员"
          message={`确定裁掉 ${confirmCut.name}（${POS_CN[confirmCut.pos]} · OVR ${confirmCut.ovr}）吗？${confirmCut.salary > 0 ? `\n裁掉后将产生 ${money(Math.round(confirmCut.salary * 0.5))} 当季死钱并计入工资单。` : ''}`}
          confirmText="确认裁掉"
          danger
          onCancel={() => setConfirmCut(null)}
          onConfirm={() => {
            const pid = confirmCut.id;
            setConfirmCut(null);
            executeCut(pid);
          }}
        />
      )}

      {confirmFinishOver && (
        <ConfirmModal
          title="阵容超过 15 人"
          message={`你当前有 ${me.players.length} 名球员，进入新赛季会自动裁掉冗余位置最弱的 ${me.players.length - 15} 人。确定直接开季吗？`}
          confirmText="自动裁剪并开季"
          onCancel={() => setConfirmFinishOver(false)}
          onConfirm={() => {
            setConfirmFinishOver(false);
            runFinish();
          }}
        />
      )}

      {view && <PlayerModal player={view.p} team={view.t} roleLabel={view.role} onClose={() => setView(null)} />}
    </div>
  );
}

function NewsList({ l }: { l: { news: string[] } }) {
  const list = [...l.news].reverse();
  return (
    <div className="news-list">
      {list.length === 0 && <div className="hint">暂无消息。</div>}
      {list.map((s, i) => <div className="news-item" key={i}>{s}</div>)}
    </div>
  );
}
