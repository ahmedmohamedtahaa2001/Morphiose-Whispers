import { createServer, type Server } from 'node:http';

export function startMockFeedServer(): Promise<{ server: Server; url: string }> {
  return new Promise((resolve) => {
    const server = createServer((_request, response) => { response.writeHead(200, { 'content-type': 'application/rss+xml' }); response.end('<rss><channel><item><title>Mock Shopify signal</title><link>https://publisher.example/story</link></item></channel></rss>'); });
    server.listen(0, '127.0.0.1', () => { const address = server.address(); if (!address || typeof address === 'string') throw new Error('Mock server failed to bind.'); resolve({ server, url: `http://127.0.0.1:${address.port}/feed.xml` }); });
  });
}
