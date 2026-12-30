import Constants from 'expo-constants';
import { Platform } from 'react-native';

// 版本清单地址（jsDelivr CDN，国内可达）
export const VERSION_JSON_URL = 'https://cdn.jsdelivr.net/gh/20Sunday15/LoRaChat@main/version.json';

export interface UpdateInfo {
  versionCode: number;
  versionName: string;
  note: string;
  apkUrl?: string;
  ipaUrl?: string;
}

/** 把 "2.1.0" 解析成可比较的数字 20100 */
export function parseVersion(v: string): number {
  const parts = String(v).split('.').map((x) => parseInt(x, 10) || 0);
  return (parts[0] || 0) * 10000 + (parts[1] || 0) * 100 + (parts[2] || 0);
}

/** 当前 App 的版本号（SDK58 已移除 nativeBuildVersion 和 platform.android.versionCode，改用 expoConfig.version） */
export function myVersionCode(): number {
  try {
    const c = Constants as any;
    const ver = c.expoConfig && c.expoConfig.version;
    if (ver) return parseVersion(String(ver));
    return 0;
  } catch {
    return 0;
  }
}

/** 按平台取下载地址：苹果读 ipaUrl，安卓读 apkUrl */
export function pickDownloadUrl(info: UpdateInfo): string {
  if (Platform.OS === 'ios') return info.ipaUrl || info.apkUrl || '';
  return info.apkUrl || '';
}

/** 检查更新 */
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
