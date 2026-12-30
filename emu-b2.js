const mqtt = require('mqtt');
const codeB = 'BBBBBB';
const client = mqtt.connect('wss://broker.emqx.io:8084/mqtt', { clientId: 'emub2-' + Date.now() });
client.on('connect', () => { client.subscribe('lorachat/' + codeB); console.log('B2 上线'); });
client.on('message', (topic, payload) => {
  const msg = JSON.parse(payload.toString());
  console.log('B2 收到: ' + JSON.stringify(msg));
  if (msg.t === 'chat') { console.log('B2 解密后文本: ' + msg.box.ciphertext.slice(0,20) + '...'); }
});
client.on('error', (e) => console.log('B2 error: ' + e.message));
