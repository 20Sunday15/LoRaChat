import { BleManager, Device, Subscription } from 'react-native-ble-plx';

// 与固件 firmware/src/main.cpp 里的 NUS 服务 UUID 对齐
const NUS_SERVICE = '6E400001-B5A3-F393-E0A9-E50E24DCCA9E';
const NUS_RX = '6E400002-B5A3-F393-E0A9-E50E24DCCA9E'; // 手机 → 固件
const NUS_TX = '6E400003-B5A3-F393-E0A9-E50E24DCCA9E'; // 固件 → 手机

// 纯 JS base64（不依赖 Hermes 的 btoa/atob）
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function bytesToB64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64[a >> 2];
    out += B64[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? B64[((b & 15) << 2) | (c >> 6)] : '=';
    out += i + 2 < bytes.length ? B64[c & 63] : '=';
  }
  return out;
}
function b64ToBytes(s: string): Uint8Array {
  const clean = s.replace(/=+$/, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (B64.indexOf(clean[i]) << 18) |
      (B64.indexOf(clean[i + 1] ?? 'A') << 12) |
      (B64.indexOf(clean[i + 2] ?? 'A') << 6) |
      B64.indexOf(clean[i + 3] ?? 'A');
    if (p < out.length) out[p++] = (n >> 16) & 0xff;
    if (p < out.length) out[p++] = (n >> 8) & 0xff;
    if (p < out.length) out[p++] = n & 0xff;
  }
  return out;
}

/** LoRa 板子（NUS 透传）的 BLE 封装 */
export class LoRaRadio {
  private manager = new BleManager();
  private device: Device | null = null;
  private sub: Subscription | null = null;
  private rxBuf = '';

  /** 扫描 8 秒，返回名字带 LoRaChat 的设备 */
  async scan(): Promise<Device[]> {
    const found: Device[] = [];
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.manager.stopDeviceScan();
        resolve(found);
      }, 8000);
      this.manager.startDeviceScan(null, { allowDuplicates: false }, (err, device) => {
        if (err) {
          clearTimeout(timer);
          reject(err);
          return;
        }
        if (device && (device.name === 'LoRaChat' || device.localName === 'LoRaChat')) {
          if (!found.some((d) => d.id === device.id)) found.push(device);
        }
      });
    });
  }

  async connect(deviceId: string): Promise<void> {
    this.device = await this.manager.connectToDevice(deviceId, {
      autoConnect: false,
      requestMTU: 247,
    });
    await this.device.discoverAllServicesAndCharacteristics();
  }

  /** 把一串文本（App 的密文消息）发到板子，板子会 LoRa 广播出去 */
  async send(text: string): Promise<void> {
    if (!this.device) throw new Error('板子未连接');
    await this.device.writeCharacteristicWithResponseForService(
      NUS_SERVICE,
      NUS_RX,
      bytesToB64(new TextEncoder().encode(text))
    );
  }

  /** 板子收到 LoRa 消息会从这里推回（可能分多包，攒到换行/超时简单拼接） */
  onReceive(cb: (text: string) => void): void {
    if (!this.device) return;
    this.sub = this.device.monitorCharacteristicForService(NUS_SERVICE, NUS_TX, (err, char) => {
      if (err || !char || !char.value) return;
      this.rxBuf += new TextDecoder().decode(b64ToBytes(char.value));
      // 固件一条消息会连发几包，简单策略：见到 } 且缓冲区以 { 开头就交付
      if (this.rxBuf.startsWith('{') && this.rxBuf.includes('}')) {
        const msg = this.rxBuf;
        this.rxBuf = '';
        cb(msg);
      }
      // 兜底：超 4KB 丢弃重建
      if (this.rxBuf.length > 4096) this.rxBuf = '';
    });
  }

  async disconnect(): Promise<void> {
    this.sub?.remove();
    this.sub = null;
    if (this.device) {
      await this.manager.cancelDeviceConnection(this.device.id).catch(() => {});
    }
    this.device = null;
  }

  destroy(): void {
    this.manager.destroy();
  }
}
