export async function extractVideoCover(videoBlob: Blob): Promise<File> {
  const coverTimeoutMs = 10_000;
  const maxCoverDimension = 1600;
  const objectUrl = URL.createObjectURL(videoBlob);
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;

  const waitForMediaEvent = (eventName: 'loadeddata' | 'seeked'): Promise<void> =>
    new Promise((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        cleanup();
        reject(new Error('انتهت مهلة تحميل إطار الفيديو.'));
      }, coverTimeoutMs);
      const cleanup = () => {
        window.clearTimeout(timeout);
        video.removeEventListener(eventName, onReady);
        video.removeEventListener('error', onError);
      };
      const onReady = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error('تعذر قراءة الفيديو لاستخراج صورة الغلاف.'));
      };
      video.addEventListener(eventName, onReady, { once: true });
      video.addEventListener('error', onError, { once: true });
    });

  try {
    const loadedData = waitForMediaEvent('loadeddata');
    video.src = objectUrl;
    await loadedData;
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.videoWidth <= 0 || video.videoHeight <= 0) {
      throw new Error('أبعاد الفيديو غير صالحة لاستخراج صورة الغلاف.');
    }

    if (Number.isFinite(video.duration) && video.duration > 0) {
      const targetTime = video.duration > 1 ? 1 : video.duration / 2;
      if (Math.abs(video.currentTime - targetTime) > 0.01) {
        const seeked = waitForMediaEvent('seeked');
        video.currentTime = targetTime;
        await seeked;
      }
    }

    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.videoWidth <= 0 || video.videoHeight <= 0) {
      throw new Error('لم يصبح إطار الفيديو جاهزاً لاستخراج صورة الغلاف.');
    }

    const scale = Math.min(1, maxCoverDimension / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('تعذر إنشاء مساحة لصورة الغلاف.');
    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    const coverBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('تعذر تحويل إطار الفيديو إلى صورة JPEG.'));
      }, 'image/jpeg', 0.88);
    });

    return new File([coverBlob], 'video-cover.jpg', { type: 'image/jpeg' });
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}
