import { useEffect, useState } from 'react';
import { api } from '../api.js';

function keyBytes(base64url) {
  const base64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

const supported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export default function WicketAlerts({ matchId }) {
  const [registration, setRegistration] = useState(null);
  const [state, setState] = useState('off');
  const [message, setMessage] = useState(null);

  useEffect(() => {
    if (!supported) return;
    navigator.serviceWorker.getRegistration().then(async (reg) => {
      if (!reg) return;
      setRegistration(reg);
      if (await reg.pushManager.getSubscription()) setState('on');
    }).catch((err) => console.warn('Could not check wicket alerts:', err.message));
  }, []);

  // Push needs the service worker, which only runs in the built app.
  if (!supported || !registration) return null;

  async function turnOn() {
    setMessage(null);
    try {
      const { publicKey } = await api('/push/key');
      if (await Notification.requestPermission() !== 'granted') {
        setMessage('Notifications are blocked for this site. Allow them in your browser settings to get wicket alerts.');
        return;
      }
      const sub = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
      await api('/push/subscribe', { method: 'POST', body: { matchId, subscription: sub.toJSON() } });
      setState('on');
    } catch (err) {
      setMessage(err.status === 404 ? 'Wicket alerts are not available on this server.' : `Could not turn on wicket alerts. ${err.message}`);
    }
  }

  async function turnOff() {
    const sub = await registration.pushManager.getSubscription();
    if (sub) {
      await api('/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }).catch((err) => console.warn('Unsubscribe failed:', err.message));
      await sub.unsubscribe();
    }
    setState('off');
  }

  return (
    <div className="alerts">
      {state === 'on' ? (
        <button type="button" className="chip" onClick={turnOff} aria-pressed="true">Wicket alerts on. Turn off</button>
      ) : (
        <button type="button" className="chip" onClick={turnOn} aria-pressed="false">Get wicket alerts</button>
      )}
      {message && <p role="status" className="muted small">{message}</p>}
    </div>
  );
}
