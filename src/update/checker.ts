import Constants from 'expo-constants';
import { Platform } from 'react-native';

// 版本清单地址（等托管建好后填真实地址）
export const VERSION_JSON_URL = 'https://raw.githubusercontent.com/lorachat/updates/main/version.json';

export interface UpdateInfo {
  versionCode: number;
  versionName: string;
  note: string;   // 更新说明
  apkUrl?: string; // 安卓下载地址
  ipaUrl?: string; // 苹果下载地址
}

/** 当前 App 的 versionCode（从 native 读） */
export function myVersionCode(): number {
  try {
    const v = (Constants as any).nativeBuildVersion;
    return typeof v === 'number' ? v : parseInt(String(v ?? '0'), 10) || 0;
  } catch {
    return 0;
  }
}

/** 按平台取下载地址：苹果读 ipaUrl（没有就用 apkUrl），安卓读 apkUrl */
export function pickDownloadUrl(info: UpdateInfo): string {
  if (Platform.OS === 'ios') return info.ipaUrl || info.apkUrl || '';
  return info.apkUrl || '';
}

/** 检查更新：有新版本返回 UpdateInfo，否则返回 null */
export async function checkUpdate(): Promise<UpdateInfo | null> {
  try {
    const res = await fetch(VERSION_JSON_URL, { headers: { 'Cache-Control': 'no-cache' } });
    if (!res.ok) return null;
    const info = (await res.json()) as UpdateInfo;
    if (info && info.versionCode > myVersionCode()) return info;
    return null;
  } catch {
    return null;
  }
}
