import TcpSocket from 'react-native-tcp-socket';

const PORT = 43210;

type Handler = (msg: any) => void;

/**
 * 局域网节点：一台开服务器（主机），另一台连它，然后走 JSON 行协议互发消息。
 * 用于「热点/同一 WiFi」下的点对点聊天 + 加好友。
 */
export class LanNode {
  private server: any = null;
  private socket: any = null;
  private buffer = '';

  onMessage: Handler = () => {};
  onPeerConnected: () => void = () => {};
  onClose: () => void = () => {};

  isHost(): boolean {
    return this.server !== null;
  }

  /** 主机：开服务器，等对方连 */
  async startServer(): Promise<void> {
    this.server = TcpSocket.createServer((socket: any) => {
      this.socket = socket;
      this.attachSocket(socket);
      this.onPeerConnected();
    });
    this.server.listen({ port: PORT, host: '0.0.0.0' });
  }

  /** 客户端：连主机的 IP */
  connect(ip: string): void {
    const socket = TcpSocket.createConnection({ port: PORT, host: ip }, () => {
      this.socket = socket;
      this.attachSocket(socket);
      this.onPeerConnected();
    });
    socket.on('error', () => this.onClose());
  }

  private attachSocket(socket: any): void {
    socket.on('data', (data: any) => {
      this.buffer += data.toString('utf8');
      let idx;
      while ((idx = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, idx);
        this.buffer = this.buffer.slice(idx + 1);
        try { this.onMessage(JSON.parse(line)); } catch {}
      }
    });
    socket.on('close', () => this.onClose());
    socket.on('error', () => this.onClose());
  }

  send(obj: any): void {
    if (this.socket) {
      this.socket.write(JSON.stringify(obj) + '\n');
    }
  }

  close(): void {
    try { this.socket?.destroy(); } catch {}
    try { this.server?.close(); } catch {}
    this.socket = null;
    this.server = null;
  }
}
