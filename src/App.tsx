// NBA 经理 · 主壳：标题屏 / 游戏内导航 / 休赛期衔接
import { useState } from 'react';
import { useGame } from './ui/useGame';
import { TitleScreen } from './ui/TitleScreen';
import { ChangelogModal } from './ui/ChangelogModal';
import { RulesModal } from './ui/RulesModal';
import { ScheduleView } from './ui/ScheduleView';
import { RosterView } from './ui/RosterView';
import { TradeView } from './ui/TradeView';
import { FreeMarketView } from './ui/FreeMarketView';
import { LeagueView } from './ui/LeagueView';
import { DraftView } from './ui/DraftView';
import { OffseasonView } from './ui/OffseasonView';
import { useBackdropRotation } from './ui/backdrops';
import { beginOffseason } from './engine/offseason';
import { playoffChampion, playoffDone } from './engine/league';
import { TeamLogo } from './ui/TeamLogo';

type ViewKey = 'schedule' | 'roster' | 'trade' | 'market' | 'league' | 'draft';

const NAV: { key: ViewKey; label: string }[] = [
  { key: 'schedule', label: '🏀 赛程' },
  { key: 'roster', label: '🧩 阵容' },
  { key: 'trade', label: '🤝 交易' },
  { key: 'market', label: '💼 自由市场' },
  { key: 'league', label: '📊 联盟' },
  { key: 'draft', label: '🎓 新秀' },
];

const SEEN_VER_KEY = 'nba-manager-seen-ver';
const APP_VER = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.2.0';

function GameBackdrop() {
  const { srcs, active } = useBackdropRotation();
  return (
    <div className="game-bg-wrap">
      <div className="game-bg" style={{ backgroundImage: `url(${srcs[0]})`, opacity: active === 0 ? 1 : 0 }} />
      <div className="game-bg" style={{ backgroundImage: `url(${srcs[1]})`, opacity: active === 1 ? 1 : 0 }} />
    </div>
  );
}

export default function App() {
  const api = useGame();
  const [view, setView] = useState<ViewKey>('schedule');
  const [showChangelog, setShowChangelog] = useState(() => {
    try { return localStorage.getItem(SEEN_VER_KEY) !== APP_VER; } catch { return true; }
  });
  const [showRules, setShowRules] = useState(false);

  const closeChangelog = () => {
    try { localStorage.setItem(SEEN_VER_KEY, APP_VER); } catch { /* ignore */ }
    setShowChangelog(false);
  };

  if (!api.league) {
    return (
      <>
        <TitleScreen api={api} onOpenRules={() => setShowRules(true)} />
        {showChangelog && <ChangelogModal onClose={closeChangelog} />}
        {showRules && <RulesModal onClose={() => setShowRules(false)} />}
      </>
    );
  }

  const l = api.league;
  const me = l.teams[l.userTeamId];
  const champ = playoffChampion(l);
  const seasonOver = playoffDone(l) && !l.offseason;

  const handleSeasonEnd = () => {
    beginOffseason(l);
    api.tick();
    setView('schedule');
  };

  const saveClock = api.saveError
    ? '⚠️ 保存失败'
    : api.dirty
      ? '⏳ 保存中…'
      : api.saveTime
        ? `已存档 ${new Date(api.saveTime).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`
        : '';

  const badgeOf = (key: ViewKey): number => {
    if (key === 'schedule') return l.pendingEvents?.length ?? 0;
    if (key === 'trade') return l.tradeOffers?.length ?? 0;
    return 0;
  };

  const statusBanners = (
    <>
      {api.saveError && (
        <div className="err-banner" onClick={() => void api.saveNow()}>
          ⚠️ 存档写入失败：{api.saveError}（点击重试）
        </div>
      )}
      {api.recoveredNotice && (
        <div className="err-banner info" onClick={() => api.clearNotices()}>
          ℹ️ {api.recoveredNotice}（点击关闭）
        </div>
      )}
    </>
  );

  if (l.offseason) {
    return (
      <div className="shell">
        <GameBackdrop />
        <header className="topbar">
          <div className="tb-left">
            <span className="logo">🏀 <span className="logo-text">NBA 经理</span></span>
            <span className="tb-team"><TeamLogo abbr={me.abbr} size="xs" /><b>{me.abbr}</b><span className="dim">{me.win}-{me.loss}</span></span>
          </div>
          <div className="tb-right">
            <span className={`save-state ${api.saveError ? 'err' : ''}`}>{saveClock}</span>
            <button className="btn sm" onClick={() => void api.saveNow()} title="立即保存当前进度">💾 保存</button>
            <button className="btn sm" onClick={() => setShowRules(true)}>📖 规则</button>
            <span className="season-chip">赛季 {l.season} 结束 · 休赛期</span>
            <button className="btn danger" onClick={() => void api.resetToTitle()}>主菜单</button>
          </div>
        </header>
        <main className="main">
          {statusBanners}
          <OffseasonView api={api} onFinished={() => setView('schedule')} />
        </main>
        {showRules && <RulesModal onClose={() => setShowRules(false)} />}
      </div>
    );
  }

  return (
    <div className="shell">
      <GameBackdrop />
      <header className="topbar">
        <div className="tb-left">
          <span className="logo">🏀 <span className="logo-text">NBA 经理</span></span>
          <span className="tb-team"><TeamLogo abbr={me.abbr} size="xs" /><b>{me.abbr}</b><span className="dim">{me.win}-{me.loss}</span></span>
        </div>
        <nav className="tb-nav">
          {NAV.map((n) => {
            const cnt = badgeOf(n.key);
            return (
              <button key={n.key} className={`nav-btn ${view === n.key ? 'on' : ''}`} onClick={() => setView(n.key)}>
                {n.label}
                {cnt > 0 && <span className="nav-badge">{cnt}</span>}
              </button>
            );
          })}
        </nav>
        <div className="tb-right">
          <span className={`save-state ${api.saveError ? 'err' : ''}`}>{saveClock}</span>
          <button className="btn sm" onClick={() => void api.saveNow()} title="立即保存当前进度">💾 保存</button>
          <button className="btn sm" onClick={() => setShowRules(true)}>📖 规则</button>
          <span className="season-chip">赛季 {l.season} · {l.year}</span>
          <button className="btn danger" onClick={() => void api.resetToTitle()}>主菜单</button>
        </div>
      </header>

      <main className="main">
        {statusBanners}
        {view === 'schedule' && <ScheduleView api={api} onSeasonEnd={handleSeasonEnd} onGoTrade={() => setView('trade')} />}
        {view === 'roster' && <RosterView api={api} />}
        {view === 'trade' && <TradeView api={api} />}
        {view === 'market' && <FreeMarketView api={api} />}
        {view === 'league' && <LeagueView api={api} />}
        {view === 'draft' && <DraftView api={api} />}
      </main>

      {seasonOver && view !== 'schedule' && (
        <div className="season-banner" onClick={() => setView('schedule')}>
          🏁 本赛季已结束{me.id === champ ? '，你们夺冠了！' : ''} · 去「赛程」页开启休赛期
        </div>
      )}
      {showRules && <RulesModal onClose={() => setShowRules(false)} />}
    </div>
  );
}
