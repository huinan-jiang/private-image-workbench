import path from 'node:path';

const characterImages = process.env.MEMBER_CHARACTER_IMAGES
  ? process.env.MEMBER_CHARACTER_IMAGES.split(path.delimiter).filter(Boolean)
  : [
    '../小课包群发图/sample/input/1773286479576_be29ey.png',
    '../小课包群发图/sample/input/1773286480121_ocik4x.png',
  ];

const pyqRefImages = process.env.MEMBER_PYQ_REFERENCE_IMAGE
  ? [process.env.MEMBER_PYQ_REFERENCE_IMAGE]
  : [];

export default {
  modai: {
    apiKey: process.env.MODAI_API_KEY || 'YOUR_MODAI_API_KEY',
    baseUrl: 'https://conan-modai-studio.zhenguanyu.com/conan-modai-studio/api/web/ai/doubao',
    uploadUrl: 'https://conan-modai-studio.zhenguanyu.com/conan-modai-studio/api/canvas/upload-file',
    cookie: process.env.MODAI_COOKIE || 'YOUR_COOKIE_HERE',
  },
  characterImages,
  pyqRefImages,
  qunfa: {
    width: 2600,
    height: 2080,
    model: 'doubao-seedream-4.5',
  },
  pengyouquan: {
    width: 2048,
    height: 3072,
    model: 'doubao-seedream-4.5',
  },
  defaultMaxImages: 3,
  outputDir: './output',
};
