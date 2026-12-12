'use strict';
const service = require('./release.cjs').start();
const server = service.app.listen(Number(process.env.PORT) || 3000, '0.0.0.0');
process.once('SIGTERM', () => server.close(() => service.close()));
