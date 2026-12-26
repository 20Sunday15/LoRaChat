import * as SecureStore from 'expo-secure-store';

export interface MomentComment {
  name: string;
  text: string;
}

export interface Moment {
  id: string;         // 动态 ID
  authorCode: string;
  authorName: string;
  text: string;
  ts: number;
  mine: boolean;      // 是不是自己发的
  likes: string[];    // 点赞者昵称
  comments: MomentComment[];
}

const KEY = 'lora-moments';

export async function loadMoments(): Promise<Moment[]> {
  try {
    const s = await SecureStore.getItemAsync(KEY);
    return s ? (JSON.parse(s) as Moment[]) : [];
  } catch {
    return [];
  }
}

export async function saveMoments(moments: Moment[]): Promise<void> {
  try {
    await SecureStore.setItemAsync(KEY, JSON.stringify(moments));
  } catch {}
}
