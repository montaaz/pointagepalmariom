// PM2 : l'application web et le service Face ID (utilisé par install.sh).
//   pm2 start ecosystem.config.cjs      (en tant qu'utilisateur « pointage »)
const fs = require("fs")
const path = require("path")

// Les réglages viennent du fichier .env créé par install.sh.
const env = {}
try {
  for (const line of fs.readFileSync(path.join(__dirname, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2")
  }
} catch { /* pas de .env : valeurs par défaut */ }

const apps = [{
  name: "pointage-web",
  cwd: __dirname,
  script: path.join(__dirname, "node_modules/next/dist/bin/next"),
  args: "start -H 127.0.0.1 -p 3000",
  env: { ...env, NODE_ENV: "production", PORT: "3000" },
  max_memory_restart: "1G",
  restart_delay: 3000,
  time: true,
}]

const python = path.join(__dirname, "face-service/venv/bin/python")
if (fs.existsSync(python)) apps.push({
  name: "pointage-face",
  cwd: path.join(__dirname, "face-service"),
  script: python,
  args: "-m uvicorn main:app --host 127.0.0.1 --port 8090",
  interpreter: "none",
  env,
  restart_delay: 3000,
  time: true,
})

module.exports = { apps }
