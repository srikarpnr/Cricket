// Fan-out check: N WebSocket clients on the demo match, every ball must reach every client
// within 1 second, in order, with no gaps.
// Usage: node scripts/loadtest.js <baseUrl[,baseUrl2,...]> [clients=50] [seconds=30]
// Several base URLs spread the clients across instances (to check Redis fan-out).
import WebSocket from 'ws';

const [urls = 'http://localhost:4000', clientArg = '50', secondsArg = '30'] = process.argv.slice(2);
const bases = urls.split(',');
const clientCount = Number(clientArg);
const seconds = Number(secondsArg);

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];

function openClient(base, index) {
  const client = { index, base, helloSeq: null, received: new Map(), gaps: 0, lastSeq: null, errors: 0 };
  const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/ws?matchId=demo`);
  client.ws = ws;
  client.opened = new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  ws.on('error', () => { client.errors += 1; });
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw);
    if (msg.type === 'hello') client.helloSeq = msg.lastSeq;
    if (msg.type !== 'ball') return;
    if (client.lastSeq !== null && msg.seq !== client.lastSeq + 1) client.gaps += 1;
    client.lastSeq = msg.seq;
    client.received.set(msg.seq, { at: Date.now(), ts: msg.ts });
  });
  return client;
}

const clients = Array.from({ length: clientCount }, (_, i) => openClient(bases[i % bases.length], i));
await Promise.all(clients.map((c) => c.opened));
console.log(`${clientCount} clients connected across ${bases.length} instance(s); listening for ${seconds}s…`);
await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
for (const c of clients) c.ws.close();

// Only balls bowled after every client was connected count towards "every client got it".
const firstSeq = Math.max(...clients.map((c) => c.helloSeq ?? 0)) + 1;
const lastSeq = Math.min(...clients.map((c) => c.lastSeq ?? 0));
const delays = [];
const spreads = [];
let missing = 0;
for (let seq = firstSeq; seq <= lastSeq; seq += 1) {
  const times = [];
  for (const c of clients) {
    const r = c.received.get(seq);
    if (!r) {
      missing += 1;
      continue;
    }
    times.push(r.at);
    delays.push(r.at - r.ts);
  }
  if (times.length) spreads.push(Math.max(...times) - Math.min(...times));
}
delays.sort((a, b) => a - b);
spreads.sort((a, b) => a - b);
const gaps = clients.reduce((sum, c) => sum + c.gaps, 0);
const balls = lastSeq - firstSeq + 1;

console.log(`balls checked: ${balls} (seq ${firstSeq}..${lastSeq}), deliveries: ${delays.length}, missing: ${missing}, gaps: ${gaps}`);
console.log(`delay from ball creation (ms): p50 ${percentile(delays, 50)}, p95 ${percentile(delays, 95)}, max ${delays.at(-1)}`);
console.log(`spread across clients (ms):    p50 ${percentile(spreads, 50)}, p95 ${percentile(spreads, 95)}, max ${spreads.at(-1)}`);
const pass = balls > 0 && missing === 0 && gaps === 0 && delays.at(-1) < 1000;
console.log(pass ? 'PASS: every ball reached every client within 1 second' : 'FAIL');
process.exit(pass ? 0 : 1);
