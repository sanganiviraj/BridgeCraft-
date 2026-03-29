const http = require('http');
const url = require('url');

let storedPrompts = [];

function sendJSON(res, status, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
    res.end(body);
}

const server = http.createServer((req, res) => {
    const parsed = url.parse(req.url, true);
    const pathname = parsed.pathname;
    const method = req.method;

    if (method === 'POST') {
        let data = '';
        req.on('data', chunk => data += chunk);
        req.on('end', () => {
            let body = {};
            try { body = JSON.parse(data || '{}'); } catch (e) { body = {}; }
            console.log(`[MockBridge] POST ${pathname} ->`, body);

            if (pathname === '/workspace') return sendJSON(res, 200, { ok: true });

            if (pathname === '/event') {
                if (body && body.type === 'file_update') {
                    storedPrompts.push({ id: Date.now(), text: `File update: ${body.data.path}` });
                    if (storedPrompts.length > 20) storedPrompts.shift();
                }
                return sendJSON(res, 200, { ok: true });
            }

            if (pathname === '/prompts/clear') {
                const ids = Array.isArray(body.ids) ? body.ids : [];
                storedPrompts = storedPrompts.filter(p => !ids.includes(p.id));
                return sendJSON(res, 200, { ok: true });
            }

            return sendJSON(res, 200, { ok: true, received: body });
        });
        return;
    }

    if (method === 'GET') {
        if (pathname === '/prompts/pending') return sendJSON(res, 200, { prompts: storedPrompts });
        return sendJSON(res, 200, { ok: true });
    }

    sendJSON(res, 404, { error: 'not found' });
});

const port = process.env.BRIDGE_PORT || 3001;
server.listen(port, () => console.log(`[MockBridge] Listening on http://0.0.0.0:${port}`));

process.on('SIGINT', () => { console.log('[MockBridge] Shutting down'); server.close(() => process.exit(0)); });
