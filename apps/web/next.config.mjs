/** Static export: the UI is a client-rendered SPA hostable on any free static host (GitHub Pages / Cloudflare Pages). */
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';
export default { output: 'export', basePath, images: { unoptimized: true }, trailingSlash: true, reactStrictMode: true, transpilePackages: ['@propertysphere/shared'] };
