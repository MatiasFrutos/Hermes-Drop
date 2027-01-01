// PM2: mantiene Hermes Drop corriendo y lo reinicia si se cae o si reinicia el VPS.
//   pm2 start ecosystem.config.cjs --env production && pm2 save
module.exports = {
  apps: [
    {
      name: "hermes-drop",
      script: "backend/server.js",
      cwd: __dirname,
      instances: 1, // el límite de peticiones vive en memoria: usar una sola instancia
      autorestart: true,
      max_memory_restart: "300M",
      env: { NODE_ENV: "development" },
      env_production: { NODE_ENV: "production" }
    }
  ]
};
