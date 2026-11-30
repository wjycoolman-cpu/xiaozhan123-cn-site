'use strict';

const PhotoEncode = (() => {
  const MAX_EDGE = 1600;
  const QUALITY = 0.90;
  const MAX_BYTES = 8_000_000;
  const JPEG_PREFIX = 'data:image/jpeg;base64,';

  function dimensions(frame) {
    const width = frame?.videoWidth ?? frame?.naturalWidth ?? frame?.width;
    const height = frame?.videoHeight ?? frame?.naturalHeight ?? frame?.height;
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
      throw Error('相机画面尚未准备好，请重试');
    }
    const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
    return {width:Math.max(1, Math.round(width * scale)), height:Math.max(1, Math.round(height * scale))};
  }

  function readDataURL(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reader.onabort = () => reject(Error('无法读取编码结果'));
      reader.readAsDataURL(blob);
    });
  }

  function limited(promise, milliseconds) {
    let timer;
    return Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('编码超时')), milliseconds);
    })]).finally(() => clearTimeout(timer));
  }

  function unpack(dataURL) {
    if (typeof dataURL !== 'string' || !dataURL.startsWith(JPEG_PREFIX)) throw Error('编码结果不是JPEG');
    const jpeg = dataURL.slice(JPEG_PREFIX.length);
    if (!jpeg.startsWith('/9j/') || jpeg.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(jpeg)) throw Error('JPEG数据不完整');
    const bytes = jpeg.length / 4 * 3 - (jpeg.endsWith('==') ? 2 : jpeg.endsWith('=') ? 1 : 0);
    if (bytes > MAX_BYTES) throw Error('JPEG照片超过8MB');
    return {jpeg,bytes};
  }

  function makeEncoder({createCanvas = () => document.createElement('canvas'), readBlob = readDataURL, timeoutMs = 8000} = {}) {
    return async function encode(frame) {
      const size = dimensions(frame);
      let canvas;
      try {
        canvas = createCanvas();
        canvas.width = size.width;
        canvas.height = size.height;
        const context = canvas.getContext('2d');
        if (!context || canvas.width !== size.width || canvas.height !== size.height) throw Error('画布不可用');
        if ('imageSmoothingQuality' in context) context.imageSmoothingQuality = 'high';
        context.drawImage(frame, 0, 0, size.width, size.height);
      } catch {
        throw Error('无法读取相机画面，请重新开启相机后重试');
      }

      if (typeof canvas.toBlob === 'function') {
        try {
          const blob = await limited(new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', QUALITY)), timeoutMs);
          if (!blob || blob.type !== 'image/jpeg' || blob.size < 1 || blob.size > MAX_BYTES) throw Error('JPEG编码结果不可用');
          const result = unpack(await limited(Promise.resolve(readBlob(blob)), timeoutMs));
          if (result.bytes !== blob.size) throw Error('JPEG读取长度不符');
          return {...size,...result,method:'toBlob'};
        } catch {
          // The original synchronous API remains available at the same size and quality.
        }
      }
      try {
        return {...size,...unpack(canvas.toDataURL('image/jpeg', QUALITY)),method:'toDataURL'};
      } catch {
        throw Error('无法生成JPEG照片，请重试拍摄');
      }
    };
  }

  return {encode:makeEncoder(), dimensions, makeEncoder};
})();

if (typeof module !== 'undefined' && module.exports) module.exports = PhotoEncode;
