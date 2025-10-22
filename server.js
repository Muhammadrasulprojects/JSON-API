const http = require('http');
const fs = require('fs').promises;
const path = require('path');
const url = require('url');
require('dotenv').config();

const PORT = process.env.PORT || 5000;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'users.json');

async function readUsers() {
    try {
        const data = await fs.readFile(DATA_FILE, 'utf8');
        return JSON.parse(data);
    } catch (err) {
        console.error('readUsers error:', err.message);
        return [];
    }
}

async function writeUsers(users) {
    try {
        await fs.writeFile(DATA_FILE, JSON.stringify(users, null, 2), 'utf8');
    } catch (err) {
        console.error('writeUsers error:', err.message);
        throw err;
    }
}

function sendJSON(res, statusCode, data) {
    const body = JSON.stringify(data);
    res.writeHead(statusCode, {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body)
    });
    res.end(body);
}

function parseRequestBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';
        req.on('data', chunk => {
            body += chunk.toString();
            if (body.length > 1e6) {
                req.connection.destroy();
                reject(new Error('Payload too large'));
            }
        });
        req.on('end', () => {
            if (!body) return resolve({});
            try {
                const parsed = JSON.parse(body);
                resolve(parsed);
            } catch (err) {
                reject(new Error('Invalid JSON'));
            }
        });
        req.on('error', err => reject(err));
    });
}

function extractIdFromPath(pathname) {
    const parts = pathname.split('/').filter(Boolean);
    if (parts.length === 3) {
        const maybeId = Number(parts[2]);
        return Number.isInteger(maybeId) ? maybeId : null;
    }
    return null;
}

const server = http.createServer(async (req, res) => {
    const parsed = url.parse(req.url, true);
    const pathname = parsed.pathname;
    const method = req.method.toUpperCase();

    try {
        if (method === 'GET' && pathname === '/api/users') {
            const users = await readUsers();
            const q = parsed.query;
            if (q && q.limit) {
                const limit = parseInt(q.limit, 10) || users.length;
                return sendJSON(res, 200, users.slice(0, limit));
            }
            return sendJSON(res, 200, users);
        }

        if (method === 'GET' && pathname.startsWith('/api/users/')) {
            const id = extractIdFromPath(pathname);
            if (!id) return sendJSON(res, 400, { error: 'Invalid id' });

            const users = await readUsers();
            const user = users.find(u => u.id === id);
            if (!user) return sendJSON(res, 404, { error: 'User not found' });
            return sendJSON(res, 200, user);
        }

        if (method === 'POST' && pathname === '/api/users') {
            const ctype = req.headers['content-type'] || '';
            if (!ctype.includes('application/json')) {
                return sendJSON(res, 400, { error: 'Content-Type must be application/json' });
            }

            const body = await parseRequestBody(req).catch(e => { throw e; });
            if (!body.name || !body.email) {
                return sendJSON(res, 400, { error: 'name and email are required' });
            }

            const users = await readUsers();
            const newId = users.length ? Math.max(...users.map(u => u.id)) + 1 : 1;
            const newUser = {
                id: newId,
                name: body.name,
                email: body.email,
                age: body.age || null,
                city: body.city || ''
            };

            users.push(newUser);
            await writeUsers(users);
            return sendJSON(res, 201, newUser);
        }

        if (method === 'PUT' && pathname.startsWith('/api/users/')) {
            const id = extractIdFromPath(pathname);
            if (!id) return sendJSON(res, 400, { error: 'Invalid id' });

            const ctype = req.headers['content-type'] || '';
            if (!ctype.includes('application/json')) {
                return sendJSON(res, 400, { error: 'Content-Type must be application/json' });
            }

            const body = await parseRequestBody(req).catch(e => { throw e; });

            const users = await readUsers();
            const idx = users.findIndex(u => u.id === id);
            if (idx === -1) return sendJSON(res, 404, { error: 'User not found' });

            const user = users[idx];
            users[idx] = {
                ...user,
                name: body.name !== undefined ? body.name : user.name,
                email: body.email !== undefined ? body.email : user.email,
                age: body.age !== undefined ? body.age : user.age,
                city: body.city !== undefined ? body.city : user.city
            };

            await writeUsers(users);
            return sendJSON(res, 200, users[idx]);
        }

        if (method === 'DELETE' && pathname.startsWith('/api/users/')) {
            const id = extractIdFromPath(pathname);
            if (!id) return sendJSON(res, 400, { error: 'Invalid id' });

            const users = await readUsers();
            const idx = users.findIndex(u => u.id === id);
            if (idx === -1) return sendJSON(res, 404, { error: 'User not found' });

            const deleted = users.splice(idx, 1)[0];
            await writeUsers(users);
            return sendJSON(res, 200, { success: true, user: deleted });
        }

        if (pathname.startsWith('/api/')) {
            return sendJSON(res, 404, { error: 'Not found' });
        }

        if (method === 'GET' && pathname === '/') {
            res.writeHead(200, { 'Content-Type': 'text/plain' });
            return res.end('Simple JSON API. Try /api/users');
        }

        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not found');
    } catch (err) {
        console.error('Server error:', err.message);
        sendJSON(res, 500, { error: 'Server error', details: err.message });
    }
});

server.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});
