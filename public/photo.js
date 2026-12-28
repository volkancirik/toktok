// The bytes of a file as text, and an address that this page can show.
const text = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = no; r.readAsDataURL(blob); });
// The page needs only the newest pictures, so the addresses of older ones go away.
const made = [];
export async function packed(canvas) { const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', .85)), url = URL.createObjectURL(blob); made.push(url); if (made.length > 12) URL.revokeObjectURL(made.shift()); return { data: await text(blob), url }; }
// A file that is no picture goes out as it is.
export async function pack(file) { if (!file.size) throw new Error('This file is empty.'); if (file.size > 1e7) throw new Error('This file is too large. TokTok can send up to 10 MB.'); return { name: file.name, size: file.size, data: await text(file) }; }

// Makes a picture small before it leaves the phone. This also removes the place and the time that a camera writes into it.
// file: also the address of a picture that the page has already.
export async function shrink(file, side = 2000) {
  const own = typeof file !== 'string', from = own ? URL.createObjectURL(file) : file, img = new Image(); img.src = from;
  try {
    await img.decode();
    const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas'), x = c.getContext('2d');
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k)); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    return await packed(c);
  } finally { if (own) URL.revokeObjectURL(from); }
}
