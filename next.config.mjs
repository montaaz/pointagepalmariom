import path from "path"
import { execSync } from "child_process"
import { fileURLToPath } from "url"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// Version de cette compilation : un téléphone resté ouvert sur l'ancienne version recharge la page
// au lieu de planter quand il demande un fichier qui n'existe plus (après une mise à jour).
const deploymentId = (() => {
    if (process.env.NEXT_DEPLOYMENT_ID) return process.env.NEXT_DEPLOYMENT_ID
    try { return execSync("git rev-parse --short=12 HEAD", { cwd: __dirname, stdio: ["ignore", "pipe", "ignore"] }).toString().trim() || undefined }
    catch { return undefined }
})()

/** @type {import('next').NextConfig} */
const nextConfig = {
    // install.sh compile dans un dossier à part (NEXT_DIST_DIR) puis l'échange avec .next :
    // l'application en ligne garde tous ses fichiers pendant la compilation.
    distDir: process.env.NEXT_DIST_DIR || ".next",
    deploymentId,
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
