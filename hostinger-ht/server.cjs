'use strict';
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const { pipeline } = require('node:stream');
const WebSocket = require('ws');

const types = { '.html':'text/html; charset=utf-8', '.js':'application/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8', '.svg':'image/svg+xml', '.png':'image/png', '.ico':'image/x-icon', '.woff2':'font/woff2' };
const hopHeaders = new Set(['connection','keep-alive','proxy-authenticate','proxy-authorization','te','trailer','transfer-encoding','upgrade','host','x-forwarded-host','x-forwarded-for','x-forwarded-proto','forwarded']);
function createGateway(config, root) {
  const upstream = new URL(config.upstream);
  const transport = upstream.protocol === 'https:' ? https : http;
  const publicDir = path.resolve(root, 'public');
  const server = http.createServer((req, res) => {
    let url;
    try {
      if (!req.url.startsWith('/') || req.url.startsWith('//')) throw Error();
      url = new URL(req.url, 'https://frontend.invalid');
      if (url.origin !== 'https://frontend.invalid') throw Error();
    } catch { res.writeHead(400).end(); return; }
    const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
    const host = req.headers.host;
    const frontendOrigin = `${proto}://${host}`;
    const origin = req.headers.origin;
    const fetchSite = req.headers['sec-fetch-site'];
    const isWrite = !['GET','HEAD','OPTIONS'].includes(req.method);
    if ((origin && origin !== frontendOrigin) || (isWrite && fetchSite && !['same-origin','same-site','none'].includes(fetchSite)) || (isWrite && !origin)) {
      res.writeHead(403, {'Content-Type':'application/json','Cache-Control':'no-store'}).end('{"error":"Request origin not allowed"}'); return;
    }
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');
    if (proto === 'https') res.setHeader('Strict-Transport-Security','max-age=31536000; includeSubDomains');
    if (config.app === 'depot') {
      res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://unpkg.com https://cdn.sheetjs.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self' wss: https://cdn.jsdelivr.net https://unpkg.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
      res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
      res.setHeader('Cross-Origin-Opener-Policy','same-origin');
      res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    }
    res.setHeader('X-Hosting-Gateway', config.app);
    if (url.pathname === '/_hostinger/health') {
      res.writeHead(200, {'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({status:'ok',app:config.app,frontend:'hostinger',backend:upstream.hostname})); return;
    }
    if (url.pathname === '/_hostinger/events' && config.app === 'depot') {
      if (req.method !== 'GET' || (fetchSite && !['same-origin','none'].includes(fetchSite))) { res.writeHead(403).end(); return; }
      const wsUrl = new URL('/ws',upstream); wsUrl.protocol = upstream.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(wsUrl, {origin:upstream.origin,headers:{Cookie:req.headers.cookie || ''},handshakeTimeout:15000,maxPayload:262144});
      let heartbeat, expiry;
      const cleanup = () => { clearInterval(heartbeat); clearTimeout(expiry); if (ws.readyState === WebSocket.OPEN) ws.close(); else if (ws.readyState === WebSocket.CONNECTING) ws.terminate(); };
      res.on('close',cleanup);
      ws.on('open',() => {
        if (res.destroyed) { cleanup(); return; }
        res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store, no-transform','X-Accel-Buffering':'no'});
        res.write(': connected\n\n');
        heartbeat = setInterval(() => res.write(': heartbeat\n\n'),15000);
        expiry = setTimeout(() => { res.end(); cleanup(); },90000);
      });
      ws.on('message',(data) => {
        if (!res.headersSent || res.destroyed) return;
        if (res.writableLength > 262144) { res.end(); cleanup(); return; }
        try { res.write(`data: ${JSON.stringify(JSON.parse(data.toString()))}\n\n`); } catch { /* Ignore invalid upstream notifications. */ }
      });
      ws.on('unexpected-response',(_request,response) => { if (!res.headersSent) res.writeHead(response.statusCode === 401 ? 401 : 502,{'Cache-Control':'no-store'}); response.resume(); res.end(); cleanup(); });
      ws.on('error',() => { if (!res.headersSent) res.writeHead(502,{'Cache-Control':'no-store'}); res.end(); cleanup(); });
      ws.on('close',() => { res.end(); cleanup(); });
      return;
    }
    const api = url.pathname.startsWith('/api/') || ['/health','/_healthz'].includes(url.pathname);
    // Depot HTML is fetched from Render to preserve its authentication gate.
    const depotDocument = config.app === 'depot' && (url.pathname === '/app' || (!path.extname(url.pathname) && url.pathname !== '/'));
    if (!api && !depotDocument && ['GET','HEAD'].includes(req.method)) {
      let filePath;
      try {
        const name = decodeURIComponent(url.pathname);
        filePath = path.resolve(publicDir, '.' + (name === '/' ? (config.app === 'depot' ? '/login.html' : '/index.html') : name));
        if (!filePath.startsWith(publicDir + path.sep)) throw Error();
      } catch { res.writeHead(400).end(); return; }
      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        res.setHeader('Content-Type',types[path.extname(filePath)] || 'application/octet-stream');
        res.setHeader('Cache-Control',path.extname(filePath) === '.html' || url.pathname === '/sw.js' ? 'no-store' : 'public, max-age=300');
        if (req.method === 'HEAD') { res.end(); return; }
        pipeline(fs.createReadStream(filePath),res,() => {}); return;
      }
      if (config.app === 'ht-contract' && !path.extname(url.pathname)) {
        res.setHeader('Content-Type',types['.html']); res.setHeader('Cache-Control','no-store');
        if (req.method === 'HEAD') res.end(); else pipeline(fs.createReadStream(path.join(publicDir,'index.html')),res,()=>{});
        return;
      }
    }
    const headers = {};
    for (const [key,value] of Object.entries(req.headers)) if (!hopHeaders.has(key)) headers[key] = value;
    headers.host = upstream.host;
    headers['x-forwarded-proto'] = upstream.protocol.slice(0,-1);
    if (origin) headers.origin = upstream.origin;
    if (headers.referer) headers.referer = upstream.origin + '/';
    const proxy = transport.request({protocol:upstream.protocol,hostname:upstream.hostname,port:upstream.port || undefined,path:url.pathname+url.search,method:req.method,headers},(response) => {
      for (const [key,value] of Object.entries(response.headers)) {
        if (!hopHeaders.has(key) && value !== undefined) res.setHeader(key,value);
      }
      if (response.headers.location && response.headers.location.startsWith(upstream.origin+'/')) res.setHeader('Location',response.headers.location.slice(upstream.origin.length));
      if (api) res.setHeader('Cache-Control','no-store, private');
      res.writeHead(response.statusCode || 502);
      pipeline(response,res,()=>{});
    });
    proxy.setTimeout(110000,()=>proxy.destroy(Error('timeout')));
    proxy.on('error',()=> { if (!res.headersSent) res.writeHead(502,{'Content-Type':'application/json','Cache-Control':'no-store'}); res.end('{"error":"Backend temporarily unavailable. Try again shortly."}'); });
    req.on('aborted',()=>proxy.destroy());
    res.on('close',()=> { if (!res.writableEnded) proxy.destroy(); });
    req.pipe(proxy);
  });
  server.requestTimeout = 115000;
  server.headersTimeout = 30000;
  return server;
}
module.exports = {createGateway};
{
  const config = JSON.parse(fs.readFileSync(path.join(__dirname,'gateway-config.json'),'utf8'));
  const gateway = createGateway(config,__dirname);
  const previous = gateway.listeners('request')[0];
  let local;
  try { local = require('./release.cjs').start(); }
  catch(err) { console.error('Private release preparation failed',err.code || err.name); }
  gateway.removeListener('request',previous);
  gateway.on('request',(req,res)=>{
    if(req.url==='/_hostinger/check' && req.method==='GET') {
      if(!local) return res.writeHead(503,{'Cache-Control':'no-store'}).end('Release unavailable');
      req.url='/health';
      return local.app(req,res);
    }
    return previous(req,res);
  });
  gateway.listen(Number(process.env.PORT || 3000),'0.0.0.0');
}
