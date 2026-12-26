import * as SecureStore from 'expo-secure-store';

export interface ChatMsg {
  mine: boolean;
  text: string;
  ts: number;
}

const PREFIX = 'chat-';

export async function loadMessages(code: string): Promise<ChatMsg[]> {
  try {
    const s = await SecureStore.getItemAsync(PREFIX + code);
    return s ? (JSON.parse(s) as ChatMsg[]) : [];
  } catch {
    return [];
  }
}

export async function saveMessages(code: string, msgs: ChatMsg[]): Promise<void> {
  try {
    await SecureStore.setItemAsync(PREFIX + code, JSON.stringify(msgs));
  } catch {}
}

/** 追加一条消息并落盘，返回新数组 */
export async function appendMessage(code: string, msg: ChatMsg): Promise<ChatMsg[]> {
  const msgs = await loadMessages(code);
  msgs.push(msg);
  await saveMessages(code, msgs);
  return msgs;
}
