export async function createRoom(body) {
  const res = await fetch('/api/rooms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || 'Oda oluşturulamadı.');
  return data;
}

export async function getRoom(code, signal) {
  const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`, { signal });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || 'Oda bulunamadı.');
  return data;
}
