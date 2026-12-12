// Electron preload 暴露到 window.gm 的 API 类型声明

export interface SaveSlotSummary {
  name: string;
  teamId: number;
  teamName: string;
  teamAbbr: string;
  season: number;
  year: number;
  win: number;
  loss: number;
  day: number;
  offseason?: boolean;
  updatedAt: number;
}

export interface SaveMeta {
  name: string;
  mtime: number;
  size: number;
  meta?: SaveSlotSummary;
}

export interface GmApi {
  saveWrite: (name: string, data: unknown) => Promise<{ ok: boolean; file?: string; error?: string }>;
  saveWriteSync?: (name: string, data: unknown) => { ok: boolean; file?: string; error?: string };
  saveList: () => Promise<SaveMeta[]>;
  saveRead: (name: string) => Promise<{ ok: boolean; data?: unknown; error?: string; recovered?: boolean }>;
  saveRemove: (name: string) => Promise<{ ok: boolean; error?: string }>;
}

declare global {
  interface Window {
    gm?: GmApi;
  }
}

export {};
