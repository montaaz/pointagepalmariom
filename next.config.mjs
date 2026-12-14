import path from "path"
import { fileURLToPath } from "url"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

/** @type {import('next').NextConfig} */
const nextConfig = {
    typescript: {
        ignoreBuildErrors: true,
    },
    images: {
        unoptimized: true,
    },
    // Bibliothèque des pointeuses ZKTeco (sockets TCP/UDP) : chargée telle quelle par Node, pas empaquetée.
    serverExternalPackages: ["zkteco-js"],
    async headers() {
        return [{
            source: "/:path*",
            headers: [
                { key: "X-Frame-Options", value: "DENY" },
                { key: "X-Content-Type-Options", value: "nosniff" },
                { key: "Referrer-Policy", value: "same-origin" },
                { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
            ],
        }]
    },
    // Empty Turbopack config to silence Next.js 16 warning
    turbopack: {},
    webpack: (config, { dev, isServer }) => {
        if (dev && !isServer) {
            config.watchOptions = {
                ignored: [
                    path.resolve(__dirname, "node_modules"),
                    path.resolve(__dirname, ".next"),
                ],
                poll: 1000,
                aggregateTimeout: 300,
            }
        }
        return config
    },
}

export default nextConfig
