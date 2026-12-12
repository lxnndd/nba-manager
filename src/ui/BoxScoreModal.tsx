// 战报：单场双方 Box Score
import { useEffect, useState } from 'react';
import type { GameResult, LeagueState, Player, Team } from '../engine/types';
import { POS_CN } from './format';
import { PlayerModal } from './PlayerModal';
import { TeamLogo } from './TeamLogo';

function findPlayerAny(l: LeagueState, pid: number, preferTeam: Team): { p: Player; t: Team | null } | null {
  const local = preferTeam.players.find((pl) => pl.id === pid);
  if (local) return { p: local, t: preferTeam };
  for (const t of l.teams) {
    const found = t.players.find((pl) => pl.id === pid);
    if (found) return { p: found, t };
  }
  const fa = l.freeAgents.find((pl) => pl.id === pid);
  if (fa) return { p: fa, t: null };
  const exp = (l.userExpiring ?? []).find((pl) => pl.id === pid);
  if (exp) return { p: exp, t: null };
  return null;
}

export function BoxScoreModal({ l, game, title, onClose }: {
  l: LeagueState; game: GameResult; title: string; onClose: () => void;
}) {
  const away = l.teams[game.awayId];
  const home = l.teams[game.homeId];
  const awayWin = game.awayScore > game.homeScore;
  const defaultSide: 0 | 1 = game.homeId === l.userTeamId ? 1 : game.awayId === l.userTeamId ? 0 : (awayWin ? 0 : 1);
  const [side, setSide] = useState<0 | 1>(defaultSide);
  const [inspect, setInspect] = useState<{ p: Player; t: Team | null } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (inspect) setInspect(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, inspect]);

  const sideMeta = [
    { team: away, lines: game.awayBox ?? [], score: game.awayScore, win: awayWin },
    { team: home, lines: game.homeBox ?? [], score: game.homeScore, win: !awayWin },
  ];

  const meta = sideMeta[side];
  const rows = meta.lines
    .filter((b) => b.min > 0 || b.fga > 0)
    .sort((a, b) => b.min - a.min)
    .map((b) => ({ b, found: findPlayerAny(l, b.pid, meta.team) }));

  const pct = (m: number, a: number) => (a > 0 ? ` (${((m / a) * 100).toFixed(1)}%)` : '');

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal box-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="box-title">
            <div className="box-score">
              <TeamLogo abbr={away.abbr} size="sm" />
              <span className={`big ${game.awayScore > game.homeScore ? 'win' : ''}`}>{game.awayScore}</span>
              <span className="vs">{away.abbr}  VS  {home.abbr}</span>
              <span className={`big ${game.homeScore > game.awayScore ? 'win' : ''}`}>{game.homeScore}</span>
              <TeamLogo abbr={home.abbr} size="sm" />
            </div>
            <div className="box-sub">{title}</div>
          </div>
          <button className="btn-ghost" onClick={onClose}>✕</button>
        </div>
        <div className="side-tabs">
          {sideMeta.map((m, i) => (
            <button
              key={i}
              className={`side-tab ${side === i ? 'on' : ''}`}
              onClick={() => setSide(i as 0 | 1)}
            >
              <TeamLogo abbr={m.team.abbr} size="xs" /> {m.team.abbr} {m.score} <span className="side-name">{m.team.name}</span>
            </button>
          ))}
        </div>
        <div className="table-wrap">
          <table className="tbl box-tbl">
            <thead>
              <tr>
                <th>球员</th><th>位置</th>
                <th className="num">分钟</th><th className="num">得分</th><th className="num">篮板</th><th className="num">助攻</th>
                <th className="num">抢断</th><th className="num">盖帽</th><th className="num">失误</th><th className="num">犯规</th>
                <th className="num">投篮</th><th className="num">三分</th><th className="num">罚球</th><th className="num">+/−</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ b, found }) => (
                <tr key={b.pid}>
                  <td
                    className={`pl ${found ? 'clickable' : ''}`}
                    onClick={() => found && setInspect(found)}
                    title={found ? '点击查看球员详情' : undefined}
                  >
                    {found?.p.name ?? '#' + b.pid}
                  </td>
                  <td>{found ? POS_CN[found.p.pos] : '-'}</td>
                  <td className="num">{b.min}</td>
                  <td className="num hot">{b.pts}</td>
                  <td className="num">{b.reb}</td>
                  <td className="num">{b.ast}</td>
                  <td className="num">{b.stl}</td>
                  <td className="num">{b.blk}</td>
                  <td className="num">{b.tov}</td>
                  <td className="num">{b.pf}</td>
                  <td className="num">{b.fgm}-{b.fga}</td>
                  <td className="num">{b.tpm}-{b.tpa}</td>
                  <td className="num">{b.ftm}-{b.fta}</td>
                  <td className="num">{b.pm > 0 ? '+' : ''}{b.pm}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              {(() => {
                const sum = (f: (b: typeof rows[number]['b']) => number) => rows.reduce((s, r) => s + f(r.b), 0);
                const s = {
                  min: sum((b) => b.min), pts: sum((b) => b.pts), reb: sum((b) => b.reb), ast: sum((b) => b.ast),
                  stl: sum((b) => b.stl), blk: sum((b) => b.blk), tov: sum((b) => b.tov), pf: sum((b) => b.pf),
                  fgm: sum((b) => b.fgm), fga: sum((b) => b.fga),
                  tpm: sum((b) => b.tpm), tpa: sum((b) => b.tpa),
                  ftm: sum((b) => b.ftm), fta: sum((b) => b.fta),
                };
                return (
                  <tr className="box-total-row">
                    <td className="pl">总计</td>
                    <td>—</td>
                    <td className="num">{s.min}</td>
                    <td className="num">{s.pts}</td>
                    <td className="num">{s.reb}</td>
                    <td className="num">{s.ast}</td>
                    <td className="num">{s.stl}</td>
                    <td className="num">{s.blk}</td>
                    <td className="num">{s.tov}</td>
                    <td className="num">{s.pf}</td>
                    <td className="num">{s.fgm}-{s.fga}{pct(s.fgm, s.fga)}</td>
                    <td className="num">{s.tpm}-{s.tpa}{pct(s.tpm, s.tpa)}</td>
                    <td className="num">{s.ftm}-{s.fta}{pct(s.ftm, s.fta)}</td>
                    <td className="num">—</td>
                  </tr>
                );
              })()}
            </tfoot>
          </table>
        </div>
      </div>
      {inspect && <PlayerModal player={inspect.p} team={inspect.t} onClose={() => setInspect(null)} />}
    </div>
  );
}
