import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useReactToPrint } from 'react-to-print';
import { toPng } from 'html-to-image';
import { InvoicePrint } from '../InvoicePrint';
import { getCover, shortId } from '../../lib/format';

const findProduct = (item, products) => {
  if (!products?.length || !item) return null;
  if (item.product_id) {
    const byId = products.find((p) => String(p.id) === String(item.product_id));
    if (byId) return byId;
  }
  const rawName = String(item.product_name || '').trim().toLowerCase();
  if (!rawName) return null;
  const byExact = products.find((p) => p.name.trim().toLowerCase() === rawName);
  if (byExact) return byExact;
  const baseName = rawName.split(/\s+[—–-]\s+/)[0].trim();
  return products.find((p) => p.name.trim().toLowerCase() === baseName) || null;
};

const getItemImage = (item, products) => {
  if (item.image) return item.image;
  const prod = findProduct(item, products);
  return prod ? getCover(prod) : null;
};

async function toSquareDataUrl(url, size = 160) {
  if (!url) return null;
  if (url.startsWith('data:')) return url;
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = objUrl;
      });
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (!w || !h) return null;
      const side = Math.min(w, h);
      const sx = (w - side) / 2;
      const sy = (h - side) / 2;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
      return canvas.toDataURL('image/jpeg', 0.9);
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  } catch {
    return null;
  }
}

/**
 * Xuất hóa đơn để gửi cho khách:
 *  - sendImage(order): tạo ảnh PNG. Trên điện thoại mở bảng chia sẻ (gửi thẳng qua Zalo/Messenger),
 *    trên máy tính tải ảnh về để kéo vào khung chat.
 *  - download(order): tải ảnh PNG trực tiếp về máy.
 *  - share(order): chia sẻ ảnh qua Zalo / Messenger.
 *  - print(order): in hoặc lưu PDF.
 * Gắn {element} vào trang (bản hóa đơn ẩn dùng để chụp/in).
 */
export function useInvoiceExport(products = []) {
  const ref = useRef(null);
  const imgCache = useRef(new Map());
  const [order, setOrder] = useState(null);
  const [busy, setBusy] = useState(false);

  const doPrint = useReactToPrint({ contentRef: ref, documentTitle: 'Hoa_don_Tram_Hoa_Nho' });

  const render = (o) => flushSync(() => setOrder(o));

  const withImages = (o) => ({
    ...o,
    items: (o?.items || []).map((it) => ({
      ...it,
      image: getItemImage(it, products),
    })),
  });

  const print = (o) => {
    render(withImages(o));
    doPrint();
  };

  const generatePng = async (o) => {
    const itemsWithRawImg = withImages(o).items;
    const resolvedItems = await Promise.all(
      itemsWithRawImg.map(async (it) => {
        if (!it.image) return it;
        if (!imgCache.current.has(it.image)) {
          imgCache.current.set(it.image, await toSquareDataUrl(it.image));
        }
        return { ...it, image: imgCache.current.get(it.image) };
      }),
    );

    render({ ...o, items: resolvedItems });
    const dataUrl = await toPng(ref.current, {
      pixelRatio: 2,
      backgroundColor: '#ffffff',
      skipFonts: true,
      cacheBust: true,
    });
    const name = `hoa-don-${shortId(o.id)}.png`;
    const blob = await (await fetch(dataUrl)).blob();
    return { dataUrl, blob, name };
  };

  const download = async (o) => {
    setBusy(true);
    try {
      const { blob, name, dataUrl } = await generatePng(o);
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(blobUrl);
      }, 1000);
      return 'downloaded';
    } catch (err) {
      alert('Không tải được ảnh: ' + (err?.message || err));
      return 'error';
    } finally {
      setBusy(false);
    }
  };

  const share = async (o) => {
    setBusy(true);
    try {
      const { blob, name, dataUrl } = await generatePng(o);
      const file = new File([blob], name, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'Hóa đơn Trạm Hoa Nhỏ' });
          return 'shared';
        } catch (err) {
          if (err?.name === 'AbortError') return 'cancelled';
        }
      }
      // Không hỗ trợ Web Share thì tải file về
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = name;
      a.click();
      return 'downloaded';
    } catch (err) {
      alert('Không chia sẻ được ảnh: ' + (err?.message || err));
      return 'error';
    } finally {
      setBusy(false);
    }
  };

  const sendImage = async (o) => {
    const isTouch = window.matchMedia?.('(pointer: coarse)').matches;
    if (isTouch && navigator.canShare) return share(o);
    return download(o);
  };

  const element = (
    <div
      aria-hidden="true"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: 0,
        height: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
        zIndex: -9999,
        opacity: 0,
      }}
    >
      <div style={{ width: 720 }}>
        <InvoicePrint ref={ref} order={order} />
      </div>
    </div>
  );

  return { print, sendImage, download, share, busy, element };
}
