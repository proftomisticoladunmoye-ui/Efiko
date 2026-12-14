// EFIKO — creator/org branding client API. Upload a logo (free) and unlock paid certificate
// co-branding (the "equivalent of $2" one-off that puts the creator's logo on every certificate).
const GATEWAY = import.meta.env.VITE_GATEWAY || 'http://localhost:4100';
const token = () => { try { return localStorage.getItem('efiko-user-token') || ''; } catch { return ''; } };
const headers = () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` });
async function ok(res) { const d = await res.json().catch(() => ({})); if (!res.ok) throw new Error(d.error || `Request failed (${res.status})`); return d; }

export async function getBranding() {
  const r = await fetch(`${GATEWAY}/branding`, { headers: headers() });
  return ok(r); // { branding:{logo,brandName,certBranding}, price, paymentsConfigured }
}
export async function saveLogo({ logo, brandName }) {
  const r = await fetch(`${GATEWAY}/branding/logo`, { method: 'POST', headers: headers(), body: JSON.stringify({ logo, brandName }) });
  return (await ok(r)).branding;
}
export async function startBrandingCheckout() {
  const r = await fetch(`${GATEWAY}/branding/checkout`, { method: 'POST', headers: headers(), body: JSON.stringify({}) });
  return ok(r); // { checkoutUrl, reference }
}

// Read a File into a data URL, downscaling large raster images to keep the stored logo small.
export function fileToLogoDataUrl(file, maxPx = 512) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('No file chosen.'));
    if (!/^image\//.test(file.type)) return reject(new Error('Please choose an image file.'));
    // SVGs and GIFs: keep as-is (vector / animation) — just read the bytes.
    if (file.type === 'image/svg+xml' || file.type === 'image/gif') {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => reject(new Error('Could not read that file.'));
      return fr.readAsDataURL(file);
    }
    const fr = new FileReader();
    fr.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxPx / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        // PNG preserves transparency (logos usually need it).
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('Could not read that image.'));
      img.src = fr.result;
    };
    fr.onerror = () => reject(new Error('Could not read that file.'));
    fr.readAsDataURL(file);
  });
}
