// 赛程视图：模拟比赛 / 日历式查看 / 季后赛推进 / 赛季颁奖 / 置顶待处理动态
import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameResult, LeagueState, Team } from '../engine/types';
import {
  simDay, simPlayoffGame, nextGameOf, playedCount, runPlayoffRound, playoffDone,
  playoffChampion, standings, perGame, refreshPlayoffPlaceholders, TRADE_DEADLINE_DAY,
} from '../engine/league';
import { computeSeasonAwards, computeFinalsMVP } from '../engine/awards';
import { resolveTeamEvent } from '../engine/events';
import { AwardsModal, AwardCard, finalsStatLine } from './AwardsPanel';
import { BoxScoreModal } from './BoxScoreModal';
import { TeamLogo } from './TeamLogo';
import { PlayerFace } from './PlayerFace';
import { TradeOffersPanel } from './TradeOffersPanel';
import { fmt1 } from './format';
import type { GameApi } from './useGame';

type Mode = 'regular' | 'poff';
type PlayoffSeries = { awayId: number; homeId: number; awayWins: number; homeWins: number; games: GameResult[] };

export function ScheduleView({ api, onSeasonEnd, onGoTrade }: {
  api: GameApi; onSeasonEnd: () => void; onGoTrade?: () => void;
}) {
  const l = api.league!;
  const me = l.teams[l.userTeamId];
  const [report, setReport] = useState<{ userGame?: GameResult; day: number; simmed: number; label: string } | null>(null);
  const [showAwards, setShowAwards] = useState(false);
  const [seriesView, setSeriesView] = useState<PlayoffSeries | null>(null);
  const [showEliminated, setShowEliminated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const poffStarted = l.playoffRounds.length > 0;
  const regularDone = l.day >= l.totalDays;
  const champion = playoffChampion(l);
  const phase: Mode = regularDone && poffStarted ? 'poff' : 'regular';

  const myNext = useMemo(() => nextGameOf(l, me.id), [l, me.id, l.day]);
  const played = useMemo(() => playedCount(l, me.id), [l, me.id, l.results.length]);
  const wins = me.win, losses = me.loss;

  const autoAwards = useRef(false);
  useEffect(() => {
    const l2 = api.league;
    if (!l2 || l2.day < l2.totalDays) return;
    if (l2.playoffRounds.length > 0 && champion == null) return;
    if (l2.awards && l2.awards.season === l2.season) return;
    try {
      computeSeasonAwards(l2);
    } catch { /* ignore */ }
    api.tick();
    if (!autoAwards.current) {
      autoAwards.current = true;
      setShowAwards(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, regularDone, champion, l.awards?.season, l.playoffRounds.length]);

  useEffect(() => {
    if (!showEliminated) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setShowEliminated(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showEliminated]);

  const guard = (fn: () => void) => {
    try { fn(); setErr(null); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };

  const doSim = (days: number) => {
    if (busy || days <= 0) return;
    setBusy(true);
    setTimeout(() => {
      let simmed = 0;
      let lastUser: GameResult | undefined;
      let lastDay = 0;
      try {
        for (let k = 0; k < days; k++) {
          const rep = simDay(l);
          if (!rep) break;
          simmed++;
          lastDay = rep.day;
          if (rep.userGame) lastUser = rep.userGame;
        }
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      } finally {
        api.tick();
        setBusy(false);
        setManualDay(null);
        if (lastUser) {
          setReport({ userGame: lastUser, day: lastDay, simmed, label: `第 ${lastDay} 比赛日 · 你的球队` });
        } else {
          setReport(null);
        }
      }
    }, 10);
  };

  const finishRegular = () => doSim(l.totalDays - l.day);

  const poffStepOnce = (target: LeagueState): { label: string; lastUser?: GameResult; ended: boolean } => {
    refreshPlayoffPlaceholders(target);
    let rIdx = -1;
    for (let r = 0; r < target.playoffRounds.length; r++) {
      const rd = target.playoffRounds[r];
      const unfinished = rd.series.some(
        (s) => s.awayId >= 0 && s.homeId >= 0 && s.awayWins < 4 && s.homeWins < 4,
      );
      if (unfinished) { rIdx = r; break; }
    }
    if (rIdx === -1) {
      if (target.playoffRounds.length < 4) {
        const prev = target.playoffRounds[target.playoffRounds.length - 1];
        const anyDone = prev?.series.some((s) => s.awayWins >= 4 || s.homeWins >= 4) ?? false;
        if (!anyDone) return { label: '🏆 季后赛即将开始', ended: false };
        rIdx = target.playoffRounds.length;
        while (target.playoffRounds.length <= rIdx) runPlayoffRound(target, target.playoffRounds.length);
        refreshPlayoffPlaceholders(target);
      } else return { label: '🏆 季后赛已全部结束', ended: true };
    }
    const rd = target.playoffRounds[rIdx];
    let lastUser: GameResult | undefined;
    for (let si = 0; si < rd.series.length; si++) {
      const s = rd.series[si];
      if (s.awayId < 0 || s.homeId < 0) continue;
      if (s.awayWins < 4 && s.homeWins < 4) {
        const g = simPlayoffGame(target, rIdx, si);
        if (g && (s.awayId === target.userTeamId || s.homeId === target.userTeamId)) lastUser = g;
      }
    }
    if (rIdx === target.playoffRounds.length - 1 && target.playoffRounds.length < 4) {
      const anyDone = rd.series.some((s) => s.awayWins >= 4 || s.homeWins >= 4);
      if (anyDone) runPlayoffRound(target, target.playoffRounds.length);
    }
    refreshPlayoffPlaceholders(target);
    return { label: rd.label, lastUser, ended: playoffDone(target) };
  };

  const checkEliminated = () => {
    if (l.poffExitShown) return;
    const ch = playoffChampion(l);
    const eliminated = ch != null
      ? ch !== l.userTeamId
      : (() => {
          for (const rd of l.playoffRounds) {
            for (const s of rd.series) {
              if (s.awayId === l.userTeamId || s.homeId === l.userTeamId) {
                const done = s.awayWins >= 4 || s.homeWins >= 4;
                if (done) {
                  const winner = s.awayWins >= 4 ? s.awayId : s.homeId;
                  if (winner !== l.userTeamId) return true;
                }
              }
            }
          }
          return false;
        })();
    if (eliminated) {
      l.poffExitShown = true;
      setShowEliminated(true);
    }
  };

  const simOneRound = () => {
    if (busy) return;
    setBusy(true);
    setTimeout(() => {
      try {
        const st = poffStepOnce(l);
        checkEliminated();
        api.tick();
        if (st.ended) {
          setReport({ userGame: st.lastUser, day: 0, simmed: 0, label: '🏆 季后赛结束' });
        } else if (st.lastUser) {
          setReport({ userGame: st.lastUser, day: 0, simmed: 0, label: `${st.label} · 你的球队` });
        } else {
          setReport(null);
        }
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
        setManualDay(null);
      }
    }, 10);
  };

  const fastToFinals = () => {
    if (busy) return;
    setBusy(true);
    setTimeout(() => {
      try {
        let lastUser: GameResult | undefined;
        let label = '🏆 季后赛结束';
        let guard = 0;
        while (!playoffDone(l) && guard++ < 600) {
          const st = poffStepOnce(l);
          if (st.lastUser) lastUser = st.lastUser;
          if (st.ended) { label = '🏆 季后赛结束'; break; }
          label = `⏩ ${st.label} · 你的球队`;
        }
        checkEliminated();
        api.tick();
        setReport(lastUser ? { userGame: lastUser, day: 0, simmed: 0, label } : null);
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
        setManualDay(null);
      }
    }, 10);
  };

  const startPlayoffs = () => guard(() => {
    if (l.playoffRounds.length === 0) runPlayoffRound(l, 0);
    api.tick();
    setReport(null);
  });

  const giveAwards = () => guard(() => {
    computeSeasonAwards(l);
    api.tick();
  });

  const goOffseason = () => {
    if (busy) return;
    setBusy(true);
    setTimeout(() => {
      try {
        onSeasonEnd();
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    }, 10);
  };

  const fmvp = useMemo(
    () => (champion != null ? computeFinalsMVP(l) : null),
    [l, champion, l.finalsAccum.length],
  );
  const fmvpLine = useMemo(() => finalsStatLine(l, fmvp), [l, fmvp]);

  const [manualDay, setManualDay] = useState<number | null>(null);
  const calDay = Math.max(1, Math.min(l.totalDays, manualDay ?? Math.min(l.day, l.totalDays)));
  const dayGames = useMemo(() => {
    const map = new Map<number, GameResult[]>();
    for (const g of l.results) {
      const arr = map.get(g.day) ?? [];
      arr.push(g);
      map.set(g.day, arr);
    }
    return map;
  }, [l.results, l.results.length, l.day]);
  const gotoDay = (d: number) => setManualDay(Math.max(1, Math.min(l.totalDays, d)));
  const gotoMine = () => {
    if (myNext) { setManualDay(null); doSim(myNext.day - l.day); }
  };

  const pendingCnt = l.pendingEvents?.length ?? 0;
  const offersCnt = l.tradeOffers?.length ?? 0;

  return (
    <div className="view">
      <div className="status-strip">
        <div className="chip">赛季 {l.season} · {l.year}</div>
        <div className="chip">比赛日 {Math.min(l.day, l.totalDays)} / {l.totalDays}</div>
        <div className="chip strong">你的球队：{me.city} {me.name}</div>
        <div className="chip">战绩 {wins} - {losses} · 已赛 {played}/82</div>
        {!regularDone && l.day < TRADE_DEADLINE_DAY && (
          <div className="chip">距交易截止日 {TRADE_DEADLINE_DAY - l.day} 天</div>
        )}
      </div>

      {err && <div className="err-banner" onClick={() => setErr(null)}>⚠️ 操作出错了：{err}（点击关闭）</div>}

      {/* 置顶待处理事项：更衣室事件 + AI 主动交易报价 */}
      {(pendingCnt > 0 || offersCnt > 0) && (
        <div className="urgent-box">
          <div className="urgent-head">
            <span>🔔 待处理事项（{pendingCnt + offersCnt}）</span>
            {offersCnt > 0 && onGoTrade && (
              <button className="btn sm" onClick={onGoTrade}>去交易市场 ›</button>
            )}
          </div>
          {pendingCnt > 0 && (
            <div className="event-pending">
              {l.pendingEvents.map((ev) => (
                <div className="event-item" key={ev.id}>
                  <div className="event-title">{ev.title}</div>
                  <div className="event-options">
                    {ev.options.map((opt) => (
                      <button
                        key={opt.label}
                        className="btn sm"
                        onClick={() => guard(() => { resolveTeamEvent(l, ev.id, opt); api.tick(); })}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          {offersCnt > 0 && <TradeOffersPanel l={l} onAction={() => api.tick()} />}
        </div>
      )}

      {phase === 'regular' && !regularDone && (
        <div className="action-card">
          <div className="action-title">
            {myNext
              ? (
                <span className="matchup-hero">
                  <span className="dim">下一场</span>
                  <TeamLogo abbr={l.teams[myNext.awayId].abbr} size="sm" />
                  <b>{l.teams[myNext.awayId].abbr}</b>
                  <span className="dim">@</span>
                  <TeamLogo abbr={l.teams[myNext.homeId].abbr} size="sm" />
                  <b>{l.teams[myNext.homeId].abbr}</b>
                  <span className="matchup-day">第 {myNext.day} 天</span>
                </span>
              )
              : '常规赛已全部打完'}
          </div>
          <div className="btn-row">
            <button className="btn primary" disabled={busy || !myNext} onClick={() => doSim(myNext ? myNext.day - l.day : 1)}>
              ▶ 模拟到你的下一场
            </button>
            <button className="btn" disabled={busy} onClick={() => doSim(7)}>快进 7 天</button>
            <button className="btn" disabled={busy} onClick={() => doSim(30)}>快进 30 天</button>
            {l.day < TRADE_DEADLINE_DAY - 1 && (
              <button className="btn" disabled={busy} onClick={() => doSim(TRADE_DEADLINE_DAY - 1 - l.day)}>
                快进到截止日
              </button>
            )}
            <button className="btn" disabled={busy} onClick={finishRegular}>快进完常规赛</button>
          </div>
        </div>
      )}

      {regularDone && !poffStarted && (
        <div className="action-card">
          <div className="action-title">常规赛结束！最终排名见「联盟」页 · 年度奖项已自动颁发</div>
          <div className="btn-row">
            <button className="btn" onClick={() => { giveAwards(); setShowAwards(true); }}>🏅 查看赛季奖项</button>
            <button className="btn primary" onClick={startPlayoffs}>🏆 开始季后赛</button>
          </div>
        </div>
      )}

      {poffStarted && !champion && (
        <div className="action-card">
          <PlayoffBracket l={l} onSeries={setSeriesView} />
          <div className="btn-row">
            <button className="btn primary" disabled={busy} onClick={simOneRound}>▶ 模拟本轮季后赛</button>
            <button className="btn" disabled={busy} onClick={fastToFinals}>⏩ 快进到总决赛</button>
            <button className="btn" onClick={() => { giveAwards(); setShowAwards(true); }}>🏅 赛季奖项</button>
          </div>
        </div>
      )}

      {champion !== null && (
        <div className="action-card champ-card">
          <div className="champ-hero">
            <TeamLogo abbr={l.teams[champion].abbr} size="lg" />
            <div className="champ-hero-info">
              <div className="champ-hero-cap">🏆 {l.year} 赛季 NBA 总冠军</div>
              <div className="champ-hero-name">{l.teams[champion].city} {l.teams[champion].name}</div>
              <div className="champ-hero-sub">
                {champion === me.id ? '恭喜！你的球队登顶联盟！' : '下赛季继续冲击总冠军！'}
              </div>
            </div>
            <div className="champ-hero-cup">🏆</div>
          </div>
          <div className="champ-fmvp">
            <AwardCard l={l} label="总决赛 MVP（FMVP）" entry={fmvp} statsOverride={fmvpLine} />
          </div>
          <div className="champ-roster">
            <div className="champ-roster-title">🏆 {l.teams[champion].abbr} 冠军阵容</div>
            <div className="champ-roster-grid">
              {l.teams[champion].players.map((p) => {
                const pg = perGame(p);
                return (
                  <div className="champ-player" key={p.id}>
                    <PlayerFace p={p} size="sm" />
                    <div className="cp-name" title={p.name}>{p.name}</div>
                    <div className="cp-pos">{p.pos} · OVR {p.ovr}</div>
                    <div className="cp-stats">{fmt1(pg.pts)}分 · {fmt1(pg.reb)}板 · {fmt1(pg.ast)}助</div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="btn-row">
            <button className="btn" onClick={() => { giveAwards(); setShowAwards(true); }}>🏅 查看完整颁奖典礼</button>
            <button className="btn primary" disabled={busy} onClick={goOffseason}>开启休赛期 → 新赛季</button>
          </div>
        </div>
      )}

      <div className="schedule-split">
        <div className="schedule-main">
          <div className="cal-bar">
            <div className="section-title" style={{ margin: 0 }}>📅 比赛日历</div>
            <div className="cal-nav">
              <button className="btn sm" onClick={() => gotoDay(calDay - 1)} disabled={calDay <= 1}>‹ 前一天</button>
              <span className="cal-day-label">
                第 <b>{calDay}</b> / {l.totalDays} 天
                {manualDay != null && l.day !== calDay && calDay < l.day && <span className="dim">（已赛）</span>}
              </span>
              <button className="btn sm" onClick={() => gotoDay(calDay + 1)} disabled={calDay >= l.totalDays}>后一天 ›</button>
              <button className="btn sm" onClick={() => setManualDay(null)}>回到最新</button>
              {!regularDone && calDay > l.day && (
                <button className="btn sm primary" disabled={busy} onClick={() => doSim(calDay - l.day)}>
                  ⚡ 快进到第 {calDay} 天
                </button>
              )}
              {!regularDone && <button className="btn sm primary" disabled={busy || !myNext} onClick={gotoMine}>▶ 我的下一场（第 {myNext?.day ?? '?'} 天）</button>}
            </div>
          </div>
          <div className="score-list cal-list">
            {(() => {
              const done = dayGames.get(calDay);
              if (done && done.length) {
                return done.map((g, i) => {
                  const involvesMe = g.awayId === me.id || g.homeId === me.id;
                  const hasBox = involvesMe && g.awayBox;
                  return (
                    <div
                      className={`score-row ${involvesMe ? 'mine' : ''}`}
                      key={i}
                      onClick={() => hasBox && setReport({ userGame: g, day: g.day, simmed: 0, label: `第 ${g.day} 比赛日 · 战报` })}
                    >
                      <span className="score-day">第{g.day}天</span>
                      <span className={`team ${g.awayScore > g.homeScore ? 'win' : ''}`}><TeamLogo abbr={l.teams[g.awayId].abbr} size="xs" />{l.teams[g.awayId].abbr}</span>
                      <span className="score-num">{g.awayScore}</span>
                      <span className="score-dash">-</span>
                      <span className="score-num">{g.homeScore}</span>
                      <span className={`team ${g.homeScore > g.awayScore ? 'win' : ''}`}><TeamLogo abbr={l.teams[g.homeId].abbr} size="xs" />{l.teams[g.homeId].abbr}</span>
                      {involvesMe && <span className="mine-tag">{hasBox ? '点击看战报' : '你的比赛'}</span>}
                    </div>
                  );
                });
              }
              const upcoming = calDay > l.day && calDay <= l.totalDays ? (l.schedule[calDay - 1] ?? []) : [];
              if (upcoming.length) {
                return upcoming.map((ref, i) => {
                  const involvesMe = ref.awayId === me.id || ref.homeId === me.id;
                  return (
                    <div className={`score-row ${involvesMe ? 'mine' : ''} future`} key={i}>
                      <span className="score-day">第{calDay}天</span>
                      <span className="team"><TeamLogo abbr={l.teams[ref.awayId].abbr} size="xs" />{l.teams[ref.awayId].abbr}</span>
                      <span className="score-num">-</span>
                      <span className="score-dash">vs</span>
                      <span className="score-num">-</span>
                      <span className="team"><TeamLogo abbr={l.teams[ref.homeId].abbr} size="xs" />{l.teams[ref.homeId].abbr}</span>
                      {involvesMe && <span className="mine-tag">你的比赛</span>}
                      {i === 0 && <span className="future-tag">未开赛</span>}
                    </div>
                  );
                });
              }
              return <div className="hint">这一天没有比赛安排。</div>;
            })()}
          </div>
        </div>

        <div className="schedule-side">
          <div className="news-panel">
            <div className="section-title" style={{ marginTop: 0 }}>📰 球队动态</div>
            {l.news.length > 0 ? (
              <div className="news-list">
                {l.news.slice(-12).reverse().map((n, i) => (
                  <div className="news-item" key={i}>{n}</div>
                ))}
              </div>
            ) : (
              <div className="hint" style={{ marginTop: 8 }}>暂无球队动态</div>
            )}
          </div>
        </div>
      </div>

      {report?.userGame && report.userGame.awayBox && (
        <BoxScoreModal
          l={l}
          game={report.userGame}
          title={report.label}
          onClose={() => setReport(null)}
        />
      )}
      {showAwards && <AwardsModal l={l} onClose={() => setShowAwards(false)} />}
      {showEliminated && (
        <div className="modal-mask" onClick={() => setShowEliminated(false)}>
          <div className="modal elim-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div className="elim-title">😞 本季季后赛结束</div>
              <button className="btn-ghost" onClick={() => setShowEliminated(false)}>✕</button>
            </div>
            <div className="elim-body">
              <p>{me.city} {me.name} 已被淘汰出局。</p>
            </div>
            <div className="btn-row" style={{ justifyContent: 'center' }}>
              <button className="btn primary" onClick={() => { setShowEliminated(false); fastToFinals(); }}>⏩ 快进到总决赛</button>
              <button className="btn" onClick={() => setShowEliminated(false)}>继续观看</button>
            </div>
          </div>
        </div>
      )}
      {seriesView && (
        <SeriesDetailModal
          l={l}
          series={seriesView}
          onClose={() => setSeriesView(null)}
          onOpenBox={(g) => {
            setSeriesView(null);
            setReport({ userGame: g, day: g.day, simmed: 0, label: `季后赛 · 战报` });
          }}
        />
      )}
    </div>
  );
}

function PlayoffBracket({ l, onSeries }: { l: LeagueState; onSeries: (s: PlayoffSeries) => void }) {
  const meId = l.userTeamId;
  const seedMap = useMemo(() => {
    const s = standings(l);
    const m = new Map<number, number>();
    [...s.east, ...s.west].forEach((r) => m.set(r.team.id, r.rank));
    return m;
  }, [l]);
  if (!l.playoffRounds.length) return null;

  const seedOf = (tid: number) => seedMap.get(tid) ?? 0;
  const empty: PlayoffSeries = { awayId: -1, homeId: -1, awayWins: 0, homeWins: 0, games: [] };

  const SeriesCell = ({ s, side }: { s: PlayoffSeries; side: 'east' | 'west' | 'final' }) => {
    if (s.awayId < 0 && s.homeId < 0) {
      return (
        <div className="series-card placeholder">
          <div className="series-team"><span className="series-abbr">待定</span></div>
          <div className="series-score dim">-</div>
          <div className="series-team"><span className="series-abbr">待定</span></div>
        </div>
      );
    }
    const done = s.awayWins >= 4 || s.homeWins >= 4;
    const aw = s.awayId, hw = s.homeId;
    const awMe = aw === meId, hwMe = hw === meId;
    const hasMe = awMe || hwMe;
    const partial = aw < 0 || hw < 0;
    const clickable = !partial;
    const teamRow = (tid: number, me: boolean) => (
      <div className={`series-team ${me ? 'me' : ''}`}>
        <span className="series-seed">({seedOf(tid)})</span>
        <TeamLogo abbr={l.teams[tid].abbr} size="xs" />
        <span className="series-abbr">{l.teams[tid].abbr}</span>
      </div>
    );
    return (
      <div
        className={`series-card ${done ? 'done' : ''} ${partial ? 'partial' : ''} ${side === 'final' ? 'final' : ''} ${hasMe ? 'me' : ''}`}
        onClick={() => clickable && onSeries(s)}
        title={clickable ? '点击查看该系列逐场比分' : '等待对手产生'}
      >
        {aw >= 0 ? teamRow(aw, awMe) : <div className="series-team"><span className="series-abbr dim">待定</span></div>}
        <div className={`series-score ${hasMe ? 'mine' : ''}`}>{partial ? (done ? '✓ 晋级' : '-') : `${s.awayWins} - ${s.homeWins}`}</div>
        {hw >= 0 ? teamRow(hw, hwMe) : <div className="series-team"><span className="series-abbr dim">待定</span></div>}
        {done && !partial && <div className="series-win-tag">✓ 晋级</div>}
        {side === 'final' && !done && <div className="series-final-tag">🏆 总决</div>}
      </div>
    );
  };

  const sideSeries = (roundIdx: number, idxInSide: number, side: 0 | 1): PlayoffSeries => {
    const round = l.playoffRounds[roundIdx];
    if (!round) return empty;
    const half = Math.ceil(round.series.length / 2);
    return round.series[side === 0 ? idxInSide : half + idxInSide] ?? empty;
  };
  const finalSeries = (): PlayoffSeries => l.playoffRounds[3]?.series[0] ?? empty;

  const col = (title: string, items: PlayoffSeries[], side: 'east' | 'west') => (
    <div className={`poff-col ${side}`}>
      <div className="poff-col-title">{title}</div>
      <div className="poff-col-body">{items.map((s, i) => <SeriesCell s={s} side={side} key={i} />)}</div>
    </div>
  );

  return (
    <div className="poff-bracket">
      {col('🌅 东部 · 第一轮', [0, 1, 2, 3].map((i) => sideSeries(0, i, 0)), 'east')}
      {col('半决赛', [0, 1].map((i) => sideSeries(1, i, 0)), 'east')}
      {col('东部决赛', [sideSeries(2, 0, 0)], 'east')}
      <div className="poff-col final-col">
        <div className="poff-col-title">🏆 总决赛</div>
        <div className="poff-col-body"><SeriesCell s={finalSeries()} side="final" /></div>
      </div>
      {col('西部决赛', [sideSeries(2, 0, 1)], 'west')}
      {col('半决赛', [0, 1].map((i) => sideSeries(1, i, 1)), 'west')}
      {col('🌇 西部 · 第一轮', [0, 1, 2, 3].map((i) => sideSeries(0, i, 1)), 'west')}
    </div>
  );
}

function SeriesDetailModal({ l, series, onClose, onOpenBox }: {
  l: LeagueState; series: PlayoffSeries; onClose: () => void; onOpenBox: (g: GameResult) => void;
}) {
  const a = l.teams[series.awayId];
  const h = l.teams[series.homeId];
  const meId = l.userTeamId;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal series-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="box-title">
            <div className="series-modal-title">
              {a.abbr} <span className="big">{series.awayWins}</span> - <span className="big">{series.homeWins}</span> {h.abbr}
            </div>
            <div className="box-sub">{a.name} VS {h.name}</div>
          </div>
          <button className="btn-ghost" onClick={onClose}>✕</button>
        </div>
        <div className="series-games">
          {series.games.length === 0 && <div className="hint">双方尚未开打。</div>}
          {series.games.map((g, i) => {
            const mine = g.awayId === meId || g.homeId === meId;
            const hasBox = mine && !!g.awayBox;
            return (
              <div className={`series-game-row ${mine ? 'mine' : ''}`} key={i}>
                <span className="sg-idx">G{i + 1}</span>
                <TeamLogo abbr={l.teams[g.awayId].abbr} size="xs" />
                <span className="sg-abbr">{l.teams[g.awayId].abbr}</span>
                <span className="sg-score">{g.awayScore} - {g.homeScore}</span>
                <span className="sg-abbr">{l.teams[g.homeId].abbr}</span>
                <TeamLogo abbr={l.teams[g.homeId].abbr} size="xs" />
                {hasBox && <button className="btn sm" onClick={() => onOpenBox(g)}>📄 战报</button>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export type { Team };
