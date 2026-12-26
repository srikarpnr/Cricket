import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPushEndpoint, wicketNotice } from '../server/push.js';

test('only HTTPS endpoints of real push services are accepted', () => {
  for (const ok of [
    'https://fcm.googleapis.com/fcm/send/abc123',
    'https://updates.push.services.mozilla.com/wpush/v2/xyz',
    'https://web.push.apple.com/QH1234',
    'https://wns2-par02p.notify.windows.com/w/?token=abc',
  ]) assert.equal(isPushEndpoint(ok), true, ok);
  for (const bad of [
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://169.254.169.254/latest/meta-data',
    'https://localhost:4000/api',
    'https://fcm.googleapis.com.evil.example/x',
    'https://evilfcm.googleapis.com.attacker.dev/x',
    'not a url',
  ]) assert.equal(isPushEndpoint(bad), false, bad);
});

test('a wicket notice names the batter, the dismissal and the score', () => {
  const notice = wicketNotice({
    matchId: 'demo',
    wicket: { kind: 'caught', playerOut: 'Arjun Rao', fielder: 'Liam Cooper' },
    bowler: 'Owen Price',
    score: { battingTeam: 'Indigo Tigers', runs: 78, wickets: 4, overs: '9.3' },
  });
  assert.equal(notice.title, 'Wicket! Arjun Rao is out');
  assert.equal(notice.body, 'Caught off Owen Price. Indigo Tigers 78/4 (9.3 ov)');
  assert.equal(notice.url, '/match/demo');
});
