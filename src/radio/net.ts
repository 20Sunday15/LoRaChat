import mqtt from 'mqtt';

// 免费公共 MQTT 中转（EMQX），WebSocket 加密端口
const BROKER = 'wss://broker.emqx.io:8084/mqtt';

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
      this.client.subscribe('lorachat/' + myCode, { qos: 0 });
      this.onStatus('在线（互联网中转）');
    });
    this.client.on('reconnect', () => this.onStatus('重连中…'));
    this.client.on('close', () => this.onStatus('离线'));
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
