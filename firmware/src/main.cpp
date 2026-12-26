/**
 * LoRaChat 中继节点固件 —— Heltec WiFi LoRa 32 V3（SX1262 + ESP32-S3）
 *
 * 职责（三件事）：
 *   1. BLE 透传：手机 App 发的消息 → 转到 LoRa 发出去；LoRa 收到的 → 推给手机
 *   2. 自动中继：收到别人的消息，跳数没超就转发一次（让远方的节点能接力）
 *   3. 去重：记下最近见过的消息 ID，避免中继环路无限转发
 *
 * 空中帧格式（二进制，省 LoRa 每包 255 字节的配额）：
 *   [0]   0x4C  魔数
 *   [1..4] uint32 mid   消息 ID（发方随机，去重用）
 *   [5]   uint8  hop    已跳次数
 *   [6..7] uint16 len   payload 字节数（大端）
 *   [8..] payload       App 的密文串（WireMessage JSON）
 */

#include <Arduino.h>
#include <RadioLib.h>
#include <NimBLEDevice.h>

// ---------- LoRa 引脚（Heltec LoRa32 V3 官方接线） ----------
#define LORA_NSS  8
#define LORA_SCK  9
#define LORA_MOSI 10
#define LORA_MISO 11
#define LORA_RST  12
#define LORA_BUSY 13
#define LORA_DIO1 14

// ---------- LoRa 参数 ----------
#define RF_FREQ     470.0   // MHz，国内合法微功率段
#define RF_SF       12      // 扩频因子（12 最远最慢，约 0.3kbps）
#define RF_BW       125.0   // 带宽 kHz
#define RF_CR       5       // 纠错码率 4/5
#define RF_POWER    20      // dBm（SX1262 上限，板子馈电足够）
#define RF_SYNC     0x12    // 同步字，同网节点要一致

// ---------- 中继参数 ----------
#define MAX_HOP   2         // 最多中继 2 跳
#define DEDUP_MAX 64        // 去重环形缓冲大小
#define BLE_MTU   220       // BLE 单包上限，别超 244

// Heltec V3 的 SPI 引脚非常规，必须自定义 SPIClass（RadioLib 官方推荐写法）
SPIClass loraSpi(FSPI);
SPISettings loraSpiSettings(2000000, MSBFIRST, SPI_MODE0);
Module* loraModule = new Module(LORA_NSS, LORA_DIO1, LORA_RST, LORA_BUSY, loraSpi, loraSpiSettings);
SX1262 radio = new SX1262(loraModule);

// ---------- 去重环形缓冲 ----------
static uint32_t seen[DEDUP_MAX] = {0};
static uint8_t seenIdx = 0;
bool hasSeen(uint32_t mid) {
  for (uint8_t i = 0; i < DEDUP_MAX; i++) if (seen[i] == mid) return true;
  return false;
}
void remember(uint32_t mid) { seen[seenIdx++ % DEDUP_MAX] = mid; }

// ---------- BLE NUS（Nordic UART Service） ----------
static NimBLEServer* server = nullptr;
static NimBLECharacteristic* txChar = nullptr; // 固件 → 手机
static bool bleRxReady = false;
static String bleRxBuf = "";

class ServerCallbacks : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer* s, NimBLEConnInfo& info) override { }
  void onDisconnect(NimBLEServer* s, NimBLEConnInfo& info, int reason) override {
    NimBLEDevice::startAdvertising(); // 断开后重新广播，等手机重连
  }
};

class RxCallbacks : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* c, NimBLEConnInfo& info) override {
    NimBLEAttValue v = c->getValue();
    bleRxBuf += std::string(v.data(), v.size());
    bleRxReady = true;
  }
};

void setupBLE() {
  NimBLEDevice::init("LoRaChat");
  NimBLEDevice::setPower(ESP_PWR_LVL_P9);
  server = NimBLEDevice::createServer();
  server->setCallbacks(new ServerCallbacks());

  NimBLEService* svc = server->createService("6E400001-B5A3-F393-E0A9-E50E24DCCA9E");
  NimBLECharacteristic* rx = svc->createCharacteristic(
      "6E400002-B5A3-F393-E0A9-E50E24DCCA9E", NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_NR);
  txChar = svc->createCharacteristic(
      "6E400003-B5A3-F393-E0A9-E50E24DCCA9E", NIMBLE_PROPERTY::NOTIFY | NIMBLE_PROPERTY::READ);
  rx->setCallbacks(new RxCallbacks());
  svc->start();

  NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
  adv->addServiceUUID("6E400001-B5A3-F393-E0A9-E50E24DCCA9E");
  adv->start();
}

// ---------- 组帧 / 拆帧 ----------
static uint8_t frame[256];

void sendOverLoRa(uint32_t mid, uint8_t hop, const uint8_t* payload, uint16_t len) {
  uint16_t pos = 0;
  frame[pos++] = 0x4C;
  frame[pos++] = (mid >> 24) & 0xFF;
  frame[pos++] = (mid >> 16) & 0xFF;
  frame[pos++] = (mid >> 8) & 0xFF;
  frame[pos++] = mid & 0xFF;
  frame[pos++] = hop;
  frame[pos++] = (len >> 8) & 0xFF;
  frame[pos++] = len & 0xFF;
  memcpy(frame + pos, payload, len);
  pos += len;
  radio.transmit(frame, pos);
}

void handleLoRaRx() {
  int len = radio.getPacketLength();
  if (len <= 8) { radio.readData(frame, len); return; }
  int state = radio.readData(frame, len);
  if (state != RADIOLIB_ERR_NONE) return;
  if (frame[0] != 0x4C) return;

  uint32_t mid = (uint32_t(frame[1]) << 24) | (uint32_t(frame[2]) << 16) |
                 (uint32_t(frame[3]) << 8) | frame[4];
  uint8_t hop = frame[5];
  uint16_t plen = (uint16_t(frame[6]) << 8) | frame[7];
  if (plen > len - 8) return;
  if (hasSeen(mid)) return;       // 去重：见过就丢
  remember(mid);

  // 1) 推给手机
  if (txChar) {
    uint16_t off = 0;
    while (off < plen) {
      uint16_t chunk = min((uint16_t)BLE_MTU, (uint16_t)(plen - off));
      txChar->setValue(frame + 8 + off, chunk);
      txChar->notify();
      off += chunk;
      delay(15);
    }
  }

  // 2) 自动中继
  if (hop < MAX_HOP) {
    delay(80);                    // 留一点随机回退更好，这里先固定
    sendOverLoRa(mid, hop + 1, frame + 8, plen);
  }
}

void setup() {
  Serial.begin(115200);
  delay(500);

  // SPI 自定义引脚必须最先 begin
  loraSpi.begin(LORA_SCK, LORA_MISO, LORA_MOSI, LORA_NSS);

  int state = radio.begin(RF_FREQ, RF_BW, RF_SF, RF_CR, RF_SYNC, RF_POWER);
  if (state != RADIOLIB_ERR_NONE) {
    Serial.printf("LoRa init failed: %d
", state);
    while (1) delay(1000);
  }
  radio.setCRC(true);

  setupBLE();
  Serial.println("LoRaChat node ready");
}

void loop() {
  // BLE 收到 → LoRa 发出（一条消息一条消息处理）
  if (bleRxReady && !bleRxBuf.isEmpty()) {
    String payload = bleRxBuf;
    bleRxBuf = "";
    bleRxReady = false;
    uint32_t mid = esp_random();
    sendOverLoRa(mid, 0, (const uint8_t*)payload.c_str(), payload.length());
  }

  // LoRa 收到 → 转发/中继
  if (radio.available()) {
    handleLoRaRx();
  }

  delay(5);
}
