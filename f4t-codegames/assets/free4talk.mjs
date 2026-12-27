import './free4talk.js';

export const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const preview = local && new URLSearchParams(location.search).get('preview') === '1';
const events = {
  ME: 'free4talk:me',
  PARTICIPANT_LIST: 'free4talk:participant-list',
  DISPLAY_MODE: 'free4talk:display-mode',
  READY: 'free4talk:ready',
  MESSAGE: 'free4talk:message',
};
const profileStyles = {
  color: '#e9e9f1', fontFamily: 'system-ui', fontSize: '13px',
  fontWeight: '600', lineHeight: '22px', whiteSpace: 'nowrap',
  overflow: 'hidden', textOverflow: 'ellipsis',
};
let sdk;

function free4talk() {
  sdk ??= window.Free4Talk();
  return sdk;
}

function connectPreview(onMessage) {
  function post(message) {
    window.parent.postMessage(message, location.origin);
  }

  window.addEventListener('message', event => {
    if (event.source !== window.parent || event.origin !== location.origin) return;
    if (event.data && typeof event.data === 'object') onMessage(event.data);
  });
  post({ cmd: 'READY' });

  return {
    send(ids, data) {
      if (ids.length) post({ cmd: 'MESSAGE', protocol: 'TCP', to: ids.join('|'), data });
    },
  };
}

export function connect(onMessage) {
  if (window.parent === window) return null;
  if (preview) return connectPreview(onMessage);

  const bridge = free4talk();
  for (const [cmd, name] of Object.entries(events)) {
    window.addEventListener(name, ({ detail: { from, data } }) => onMessage({ cmd, from, data }));
  }
  bridge.sendReady();
  return {
    send(ids, data) {
      if (ids.length) bridge.sendTcpMessage(ids, data);
    },
  };
}

function previewProfile(type, id, styles) {
  const iframe = document.createElement('iframe');
  const url = new URL('../dev/profile.html', import.meta.url);
  url.search = new URLSearchParams({ type, id, ...styles });
  iframe.src = url.href;
  iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin');
  return iframe;
}

export function profile(id, type = 'name') {
  const avatar = type === 'avatar';
  const styles = avatar ? { width: '26px', height: '26px', overflow: 'hidden' } : profileStyles;
  const iframe = preview ? previewProfile(type, id, styles) : free4talk().createClientIframe(type, id, styles);
  iframe.title = 'Free4Talk participant ' + type;
  iframe.tabIndex = -1;
  iframe.className = avatar ? 'profile avatar' : 'profile';
  return iframe;
}
