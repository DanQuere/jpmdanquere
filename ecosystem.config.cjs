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
      SESSION_SECRET: '93c6df60658b74d76deed158b0118fa901733f7c48760b7c915e77f889d67dd5'
    }
  }]
}
