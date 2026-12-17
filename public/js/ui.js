export function toast(text) {
  const host = document.getElementById('toasts');
  if (!host) return;
  const item = document.createElement('div');
  item.className = 'toast';
  item.textContent = text;
  host.appendChild(item);
  setTimeout(() => item.remove(), 3200);
}

export function fmtTime(value) {
  const total = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  return `${minutes}:${pad(seconds)}`;
}

export function clockLabel(stamp) {
  return new Date(stamp).toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function nameHue(name) {
  let hue = 0;
  for (const char of String(name || '')) hue = (hue * 31 + char.charCodeAt(0)) % 360;
  return hue;
}
