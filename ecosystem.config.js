module.exports = {
  apps: [{
    name: 'danquere',
    script: 'server.js',
    cwd: '/var/www/danquere',
    instances: 1,
    autorestart: true,
    watch: false,
    max_memory_restart: '1G',
    env: {
      NODE_ENV: 'production',
      PORT: 5000,
      SESSION_SECRET: 'dq-950fcd7a3abb746523430f4f95982076ea0af5e007b8cd1768980bfdd435592f'
    }
  }]
}
