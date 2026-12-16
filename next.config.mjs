/** @type {import('next').NextConfig} */
// The membership card is drawn on the server (src/lib/memberCard.ts) from files
// read with fs at runtime — fonts, the logo and the brand pattern. File tracing
// cannot see fs reads, so list them for every route that draws a card.
const CARD_FILES = ["./src/assets/fonts/**", "./src/assets/card/**", "./public/assets/alostath-pattern.svg"];

const nextConfig = {
  reactStrictMode: true,
  // resvg is a native (.node) addon: load it from node_modules, don't bundle it.
  serverExternalPackages: ["@resvg/resvg-js"],
  outputFileTracingIncludes: {
    "/api/community/card/[cardId]": CARD_FILES,
    "/api/community/join": CARD_FILES,
  },
  // Media uploads go through a Server Action (admin → الوسائط, and the cover
  // image on a translation). The default 1 MB cap rejected ordinary photos;
  // 4 MB stays under Vercel's 4.5 MB request limit. Covers are also resized
  // to WebP in the browser before upload, so they are usually far smaller.
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },
  },
  images: {
    // Remote hero/editorial imagery (Framer CDN today; Supabase Storage once
    // uploads land). Extend this list when new image hosts are introduced.
    remotePatterns: [
      { protocol: "https", hostname: "framerusercontent.com" },
      { protocol: "https", hostname: "*.supabase.co" },
    ],
  },
};

export default nextConfig;
