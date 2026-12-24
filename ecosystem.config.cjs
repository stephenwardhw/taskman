const fs = require('fs');
const path = require('path');

const pkgPath = path.join(__dirname, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

module.exports = {
  apps: [
    {
      name: 'taskman',
      script: './node_modules/.bin/tsx',
      args: 'server.ts',
      version: pkg.version,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      log_date_format: 'YYYY-MM-DD HH:mm:ss.SSS Z',
      merge_logs: true,
      env: {
        NODE_ENV: 'production',
        PM2_MANAGED_TIMESTAMPS: 'true',
      },
    },
  ],
};
