'use strict';

const { createServer, request } = require('node:http');

const defaultHost = 'http://127.0.0.1:8964';
const readOnlyPostPaths = new Set([
  '/api/settings/get', '/api/secrets/read', '/api/extensions/discover',
  '/api/characters/all', '/api/characters/get', '/api/characters/chats',
  '/api/chats/get', '/api/chats/recent', '/api/chats/search', '/api/groups/all',
  '/api/worldinfo/get', '/api/worldinfo/list', '/api/themes/get',
  '/api/backgrounds/all', '/api/sprites/get', '/api/avatars/get',
  '/api/quick-replies/list', '/api/regex/get', '/api/presets/get',
  '/api/content/get', '/api/stats/get', '/api/files/verify',
  '/api/horde/text-models', '/api/horde/text-workers',
]);

// Chrome keeps the original page origin. Even a request released on tab close still passes through this server.
async function startHostGate(host = defaultHost) {
  const target = new URL(host);
  if (target.protocol !== 'http:') throw new TypeError('The test host must use HTTP.');
  const hostOrigin = target.origin;
  const blocked = [];
  const seen = new Set();
  const gate = createServer((incoming, client) => {
    let url;
    try {
      url = new URL(incoming.url, 'http://' + incoming.headers.host);
    } catch {
      client.writeHead(400).end();
      return;
    }
    if (url.origin !== hostOrigin) {
      client.writeHead(403).end();
      return;
    }
    if (url.pathname === '/api/ping' && incoming.method === 'POST') {
      // The host uses this before generation. A synthetic reply avoids extending a real login session.
      client.writeHead(204).end();
      return;
    }
    if (url.pathname === '/__lj28_transport_check__') {
      client.writeHead(200, { 'content-type': 'application/json' });
      client.end(JSON.stringify({ isolated: true }));
      return;
    }

    const method = incoming.method;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      const readOnly = method === 'POST' && (readOnlyPostPaths.has(url.pathname) ||
        /^\/api\/tokenizers\/[^/]+\/(?:count|encode|decode)$/.test(url.pathname));
      if (!readOnly) {
        blocked.push([method, url.pathname]);
        client.writeHead(403, { 'content-type': 'application/json' });
        client.end(JSON.stringify({ error: 'test transport blocks persistent writes' }));
        return;
      }
      seen.add(url.pathname);
    }

    const upstream = request(url, { method, headers: { ...incoming.headers, host: url.host } }, response => {
      client.writeHead(response.statusCode, response.headers);
      response.pipe(client);
    });
    upstream.on('error', () => {
      if (!client.headersSent) client.writeHead(502);
      client.end();
    });
    incoming.pipe(upstream);
  });

  await new Promise(resolve => gate.listen(0, '127.0.0.1', resolve));
  const port = gate.address().port;
  return {
    port,
    chromeArgs: ['--proxy-server=http://127.0.0.1:' + port, '--proxy-bypass-list=<-loopback>'],
    blocked,
    seen,
    close() {
      return new Promise(resolve => {
        gate.close(resolve);
        gate.closeAllConnections();
      });
    },
  };
}

module.exports = { startHostGate };
