// PM2 no SRV-POWER-BI. Roda o Next direto pelo node (sem npm no meio), para o PM2 controlar o processo
// certo e não deixar a porta presa ao reiniciar.
module.exports = {
  apps: [
    {
      name: 'lobot-chat',
      cwd: __dirname,
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3065 -H 0.0.0.0',
      env: { NODE_ENV: 'production', TZ: 'America/Manaus' },
      max_memory_restart: '600M',
      kill_timeout: 8000,
      node_args: '--max-http-header-size=65536',
    },
  ],
};
