import { io } from 'socket.io-client';
import { SERVER_URL } from '../api';

let sharedSocket = null;
const CHANNEL_NAME = 'anmol_live_sync';

function getSharedSocket() {
  if (typeof window === 'undefined') return null;
  if (!sharedSocket) {
    sharedSocket = io(SERVER_URL, {
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 5,
    });
  }
  return sharedSocket;
}

export function notifyLiveSync(eventName) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(`anmol:${eventName}`, { detail: { ts: Date.now() } }));
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage({ eventName, ts: Date.now() });
      ch.close();
    } catch {
      // Ignore BroadcastChannel errors
    }
  }
}

export function subscribeLiveSync(eventName, handler) {
  if (typeof window === 'undefined') return () => {};

  const onWindowEvent = () => handler();
  window.addEventListener(`anmol:${eventName}`, onWindowEvent);

  const onVisibility = () => {
    if (!document.hidden) handler();
  };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('focus', onWindowEvent);

  let channel = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = (e) => {
        if (e?.data?.eventName === eventName) handler();
      };
    } catch {
      channel = null;
    }
  }

  const socket = getSharedSocket();
  if (socket) socket.on(eventName, onWindowEvent);

  return () => {
    window.removeEventListener(`anmol:${eventName}`, onWindowEvent);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('focus', onWindowEvent);
    if (channel) channel.close();
    if (socket) socket.off(eventName, onWindowEvent);
  };
}
