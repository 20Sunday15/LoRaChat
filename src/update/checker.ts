import Constants from 'expo-constants';

// 版本清单地址（等 GitHub 账号注册后填真实地址，格式见 README 说明）
export const VERSION_JSON_URL = 'https://raw.githubusercontent.com/lorachat/updates/main/version.json';

export interface UpdateInfo {
  versionCode: number;
  versionName: string;
  note: string;   // 更新说明
  apkUrl: string; // 新 APK 下载地址
}

/** 当前 App 的 versionCode（从 native 读，安卓 build.gradle 里的 versionCode） */
export function myVersionCode(): number {
  try {
    const v = (Constants as any).nativeBuildVersion;
    return typeof v === 'number' ? v : parseInt(String(v ?? '0'), 10) || 0;
  } catch {
    return 0;
  }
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
