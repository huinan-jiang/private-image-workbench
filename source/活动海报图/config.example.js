export default {
  modai: {
    apiKey: process.env.MODAI_API_KEY || 'YOUR_MODAI_API_KEY',
    baseUrl: 'https://conan-modai-studio.zhenguanyu.com/conan-modai-studio/api/web/ai/doubao',
    uploadUrl: 'https://conan-modai-studio.zhenguanyu.com/conan-modai-studio/api/canvas/upload-file',
    cookie: process.env.MODAI_COOKIE || 'YOUR_COOKIE_HERE',
  },
  defaultWidth: 1080,
  defaultHeight: 1080,
  defaultMaxImages: 3,
  defaultModel: 'gpt-image-1',
  outputDir: './output',
};
