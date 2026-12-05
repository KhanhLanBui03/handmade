import { supabase } from './supabase';

const CLOUD_NAME = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME?.trim();
const UPLOAD_PRESET = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET?.trim();

export const isCloudinaryEnabled = Boolean(CLOUD_NAME && UPLOAD_PRESET);

/**
 * Nén ảnh trên trình duyệt trước khi upload:
 * - Giới hạn cạnh dài tối đa 1400px (đủ nét trên mọi màn hình điện thoại/máy tính)
 * - Chuyển sang WebP (hoặc JPEG nếu trình duyệt không hỗ trợ) để giảm ~85-95% dung lượng
 */
export async function compressImage(file, { maxSide = 1400, quality = 0.82 } = {}) {
  if (!file || !file.type.startsWith('image/') || file.type === 'image/gif' || file.type === 'image/svg+xml') {
    return file;
  }

  const objUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = objUrl;
    });

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return file;

    const scale = Math.min(1, maxSide / Math.max(w, h));
    const targetW = Math.max(1, Math.round(w * scale));
    const targetH = Math.max(1, Math.round(h * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const toBlob = (type) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));
    let blob = await toBlob('image/webp');
    let ext = 'webp';
    if (!blob || blob.type !== 'image/webp') {
      blob = await toBlob('image/jpeg');
      ext = 'jpg';
    }

    if (!blob || blob.size >= file.size) return file;

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
    return new File([blob], `${baseName}.${ext}`, { type: blob.type });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

async function uploadToCloudinary(file, isVideo) {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', UPLOAD_PRESET);
  formData.append('folder', 'tramhoanho');

  const resourceType = isVideo ? 'video' : 'image';
  const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD_NAME}/${resourceType}/upload`, {
    method: 'POST',
    body: formData,
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || 'Không upload được lên Cloudinary');
  }

  return { type: isVideo ? 'video' : 'image', src: data.secure_url };
}

async function uploadToSupabase(file, isVideo) {
  const fileExt = file.name.split('.').pop() || (isVideo ? 'mp4' : 'webp');
  const filePath = `${Date.now()}-${Math.random().toString(36).slice(2)}.${fileExt}`;

  const { error: uploadError } = await supabase.storage
    .from('product-images')
    .upload(filePath, file, { cacheControl: '31536000', upsert: false });
  if (uploadError) throw uploadError;

  const {
    data: { publicUrl },
  } = supabase.storage.from('product-images').getPublicUrl(filePath);

  return { type: isVideo ? 'video' : 'image', src: publicUrl };
}

/**
 * Nén ảnh (nếu là ảnh) rồi upload lên Cloudinary (nếu đã cấu hình) hoặc Supabase Storage.
 */
export async function uploadProductMedia(file) {
  const isVideo = file.type.startsWith('video/');
  const readyFile = isVideo ? file : await compressImage(file);

  if (isCloudinaryEnabled) {
    return uploadToCloudinary(readyFile, isVideo);
  }
  return uploadToSupabase(readyFile, isVideo);
}
