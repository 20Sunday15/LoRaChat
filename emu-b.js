const mqtt = require('mqtt');
const codeB = 'BBBBBB';
const client = mqtt.connect('wss://broker.emqx.io:8084/mqtt', { clientId: 'emub-' + Date.now() });
client.on('connect', () => {
  client.subscribe('lorachat/' + codeB);
  console.log('B 上线，订阅 lorachat/BBBBBB');
});
client.on('message', (topic, payload) => {
  const msg = JSON.parse(payload.toString());
  console.log('B 收到: ' + JSON.stringify(msg));
  if (msg.t === 'req') {
    console.log('B 回 accept 给 ' + msg.from);
    client.publish('lorachat/' + msg.from, JSON.stringify({ t: 'accept', code: codeB, name: '乙', salt: 'b'.repeat(32) }));
  }
});
client.on('error', (e) => console.log('B error: ' + e.message));
setTimeout(() => { console.log('B TIMEOUT 退出'); process.exit(0); }, 180000);
