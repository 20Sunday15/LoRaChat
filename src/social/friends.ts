import * as SecureStore from 'expo-secure-store';

const KEY = 'lora-friends';

export interface Friend {
  code: string;       // 好友码
  name: string;       // 对方昵称
  sessionKey: string; // 会话密钥 hex
  remark?: string;    // 备注名
  blocked?: boolean;  // 拉黑
  pinned?: boolean;   // 置顶
  unread?: number;    // 未读数
}

export function displayName(f: Friend): string {
  return (f.remark && f.remark.length > 0) ? f.remark : f.name;
}

export async function loadFriends(): Promise<Friend[]> {
  try {
    const s = await SecureStore.getItemAsync(KEY);
    return s ? (JSON.parse(s) as Friend[]) : [];
  } catch {
    return [];
  }
}

export async function saveFriends(friends: Friend[]): Promise<void> {
  try {
    await SecureStore.setItemAsync(KEY, JSON.stringify(friends));
  } catch {}
}
