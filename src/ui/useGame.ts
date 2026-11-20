// 游戏状态管理：league 真身存 ref（就地 mutate），tick 强制刷新 + 防抖自动存档
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LeagueState, SaveFile } from '../engine/types';
import { SAVE_VERSION } from '../engine/types';
import { migrateSave } from '../engine/league';

const SAVE_SLOT = 'auto';
const LS_KEY = 'nba-manager-auto';

export interface GameApi {
  league: LeagueState | null;
  hasSave: boolean;
  saveTime: number | null;
  tick: () => void;
  startNew: (l: LeagueState) => void;
  continueGame: () => Promise<boolean>;
  saveNow: () => Promise<boolean>;
  resetToTitle: () => void;
  dirty: boolean;
}

function pack(l: LeagueState): SaveFile {
  return { kind: 'nba-manager-save', saveVersion: SAVE_VERSION, league: l, updatedAt: Date.now() };
}

export function useGame(): GameApi {
  const leagueRef = useRef<LeagueState | null>(null);
  const [league, setLeague] = useState<LeagueState | null>(null);
  const [hasSave, setHasSave] = useState(false);
  const [saveTime, setSaveTime] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const timerRef = useRef<number | null>(null);
  // 版本号追踪：彻底消除连续操作/写入中再次修改导致的丢存档竞态
  const revRef = useRef(0);
  const savedRevRef = useRef(0);
  const savingRef = useRef(false);

  const persist = useCallback(async (data: SaveFile) => {
    try {
      if (window.gm) {
        const r = await window.gm.saveWrite(SAVE_SLOT, data);
        if (r.ok) return true;
      }
      localStorage.setItem(LS_KEY, JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
  }, []);

  const flushSave = useCallback(async (): Promise<boolean> => {
    const cur = leagueRef.current;
    if (!cur) return false;
    if (savingRef.current) return false;
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const targetRev = revRef.current;
    savingRef.current = true;
    const ok = await persist(pack(cur));
    savingRef.current = false;
    if (ok) {
      savedRevRef.current = targetRev;
      setSaveTime(Date.now());
      setHasSave(true);
      if (revRef.current === targetRev) {
        setDirty(false);
      } else if (leagueRef.current) {
        // 写入期间又发生了新修改 → 立即补存一次，绝不漏掉最新进度
        timerRef.current = window.setTimeout(() => { void flushSave(); }, 300);
      }
    }
    return ok;
  }, [persist]);

  const scheduleSave = useCallback(() => {
    revRef.current++;
    setDirty(true);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void flushSave();
    }, 900);
  }, [flushSave]);

  const tick = useCallback(() => {
    // ⚠️ v0.3.5 关键修复：必须从"当前 UI 对象(prev)"重建，而不是 leagueRef.current。
    // 引擎(如 simDay)就地 mutate 的是上一个 tick 产出的视图对象；若 tick 从 leagueRef.current
    // 拷贝，顶层标量字段(l.day / offseason / season…)的修改全部丢失——表现就是：
    // "比赛照常模拟(共享的 results/球员数据在涨)，但比赛日数字永远不动"。
    setLeague((prev) => {
      if (!prev) return prev;
      const next = { ...prev } as LeagueState;
      leagueRef.current = next; // 真身跟随最新对象：自动存档与后续拷贝都基于它
      return next;
    });
    scheduleSave();
  }, [scheduleSave]);

  // 组件卸载清理计时器；关闭窗口前尽量触发一次保存，避免 900ms 窗口内关窗丢进度
  useEffect(() => {
    const onUnload = () => {
      const cur = leagueRef.current;
      if (cur && revRef.current > savedRevRef.current) {
        if (window.gm) void window.gm.saveWrite(SAVE_SLOT, pack(cur));
        else {
          try { localStorage.setItem(LS_KEY, JSON.stringify(pack(cur))); } catch { /* ignore */ }
        }
      }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const startNew = useCallback((l: LeagueState) => {
    leagueRef.current = l;
    setLeague(l);
    scheduleSave();
  }, [scheduleSave]);

  const continueGame = useCallback(async (): Promise<boolean> => {
    try {
      let data: SaveFile | null = null;
      if (window.gm) {
        const r = await window.gm.saveRead(SAVE_SLOT);
        if (r.ok && r.data) data = r.data as SaveFile;
      }
      if (!data) {
        const raw = localStorage.getItem(LS_KEY);
        if (raw) data = JSON.parse(raw) as SaveFile;
      }
      if (!data || !data.league) return false;
      migrateSave(data.league); // v1 → v2 字段补齐（老档兼容）
      leagueRef.current = data.league;
      setLeague(data.league);
      setSaveTime(data.updatedAt ?? Date.now());
      setHasSave(true);
      setDirty(false);
      savedRevRef.current = revRef.current;
      return true;
    } catch {
      return false;
    }
  }, []);

  const saveNow = useCallback(async (): Promise<boolean> => {
    return flushSave();
  }, [flushSave]);

  const resetToTitle = useCallback(() => {
    const cur = leagueRef.current;
    const needFlush = !!cur && revRef.current > savedRevRef.current;
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (needFlush && cur) {
      // 返回主菜单前先把尚未落盘的修改刷入磁盘，防止丢失最后一步操作
      const snap = pack(cur);
      void persist(snap).then((ok) => {
        if (ok) {
          savedRevRef.current = revRef.current;
          setSaveTime(Date.now());
          setHasSave(true);
          setDirty(false);
        }
      });
    }
    leagueRef.current = null;
    setLeague(null);
    setDirty(false);
  }, [persist]);

  // 启动时探测存档（直接读列表 mtime，避免启动时解析整份大 JSON）
  useEffect(() => {
    (async () => {
      try {
        if (window.gm) {
          const list = await window.gm.saveList();
          const hit = list.find((m) => m.name === SAVE_SLOT);
          if (hit) {
            setHasSave(true);
            if (hit.mtime) setSaveTime(hit.mtime);
            return;
          }
        }
        if (localStorage.getItem(LS_KEY)) setHasSave(true);
      } catch { /* ignore */ }
    })();
  }, []);

  return {
    league, hasSave, saveTime, tick, startNew, continueGame, saveNow, resetToTitle, dirty,
  };
}
