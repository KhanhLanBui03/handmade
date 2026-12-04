// Khóa cuộn trang theo bộ đếm để nhiều modal/drawer mở nối tiếp nhau không làm kẹt overflow: hidden
let lockCount = 0;
let prevOverflow = '';

export function lockBodyScroll() {
  if (lockCount === 0) {
    prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  lockCount += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0) {
      document.body.style.overflow = prevOverflow;
    }
  };
}
