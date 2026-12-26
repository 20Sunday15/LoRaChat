import mqtt from 'mqtt';

// 免费公共 MQTT 中转（EMQX），WebSocket 加密端口
const BROKER = 'wss://broker.emqx.io:8084/mqtt';

/**
 * 互联网节点：连公共 MQTT 中转。
 * 每个人的好友码 = 订阅地址（lorachat/{code}），消息发到对方的地址，
 * 内容都是端到端加密的密文，中转只能看到乱码。
 */
export class NetNode {
  private client: any = null;
  onMessage: (msg: any) => void = () => {};
  onStatus: (s: string) => void = () => {};

  connect(myCode: string): void {
    this.client = mqtt.connect(BROKER, {
      clientId: 'lorachat-' + myCode + '-' + Math.random().toString(16).slice(2, 10),
      clean: true,
      reconnectPeriod: 3000,
      connectTimeout: 10000,
    });
    this.client.on('connect', () => {
      this.client.subscribe('lorachat/' + myCode);
      this.onStatus('在线（互联网中转）');
    });
    this.client.on('reconnect', () => this.onStatus('重连中…'));
    this.client.on('close', () => this.onStatus('离线'));
    this.client.on('error', () => this.onStatus('中转连接失败'));
    this.client.on('message', (topic: string, payload: any) => {
      try { this.onMessage(JSON.parse(payload.toString())); } catch {}
    });
  }

  sendTo(code: string, obj: any): void {
    if (this.client && this.client.connected) {
      this.client.publish('lorachat/' + code, JSON.stringify(obj), { qos: 0 });
    }
  }

  close(): void {
    try { this.client?.end(true); } catch {}
  }
}
