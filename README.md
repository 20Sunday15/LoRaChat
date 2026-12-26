# LoRaChat 加密短信

不依赖网络的加密聊天软件：手机 App + LoRa 板子，无网也能发加密文字，应急备用。

## 已经做好的

| 模块 | 说明 | 状态 |
|---|---|---|
| AES-256-GCM 加密 | seed + 随机 nonce 派生密钥，每条消息密钥不同 | 已验证 |
| 浮动密钥 | 不靠计数器/时间，消息丢失也不影响下一条解密 | 已验证 |
| Reed-Solomon 纠错 | k 片 + m 冗余，丢任意 m 片可完整恢复 | 已验证 |
| 分片传输协议 | 长消息切分片 + RS 编码，乱序到达也能恢复 | 已验证 |
| ESP32 板子固件 | LoRa 收发 + 自动中继 + 蓝牙透传 | 已写好（待编译） |
| 安卓 APK | 已签名，可直接安装 | 已交付 |
| 苹果包 | 云端编译 | 等注册账号 |

## 目录结构

    LoRaChat/
    ├── App.js                    # 界面（加密演示）
    ├── src/
    │   ├── crypto/
    │   │   ├── keys.ts           # 密钥生成 + HKDF 派生
    │   │   └── cipher.ts         # AES-256-GCM 加解密
    │   ├── codec/
    │   │   └── reedSolomon.ts    # Reed-Solomon 擦除码
    │   └── protocol/
    │       ├── message.ts        # 消息打包（密文串）
    │       └── fragment.ts       # 分片 + RS 编码传输
    ├── firmware/                 # ESP32 板子固件
    │   ├── platformio.ini
    │   └── src/main.cpp
    └── android/                  # 安卓原生工程（prebuild 生成）

## 怎么装（安卓）

1. 把 LoRaChat-加密短信-v1.0.apk 发到安卓手机；
2. 允许「安装未知来源应用」；
3. 点开安装，图标就是 LoRaChat。

## 下一步

1. 板子到货 → 编译烧录固件（firmware/）
2. App 接蓝牙 → 真·无网对讲
3. 注册免费账号 → 云端编苹果包 → 签名装机