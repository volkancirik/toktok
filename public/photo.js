// Makes a picture small before it leaves the phone. This also removes the place and the time that a camera writes into it.
export async function shrink(file, side = 2000) {
  const from = URL.createObjectURL(file), img = new Image(); img.src = from;
  try {
    await img.decode();
    const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas'), x = c.getContext('2d');
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k)); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', .85)), text = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); });
    return { data: text.slice(text.indexOf(',') + 1), url: URL.createObjectURL(blob) };
  } finally { URL.revokeObjectURL(from); }
}
