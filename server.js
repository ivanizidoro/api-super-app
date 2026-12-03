require('dotenv').config();

const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const http = require('http');
const { randomUUID } = require('crypto');
const { Server } = require('socket.io');
const { loadStore, persistStore } = require('./src/dataStore');
const { buildToken, createRequireAuth, createRequireTenantAccess, createRequireRole, createRequireFeature } = require('./src/auth');
const { findTenant, findUserByEmail, findUserById, generateId, slugify } = require('./src/tenantService');
const { registerAuthRoutes, registerClientRoutes, registerTenantRoutes } = require('./src/routes');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});
const eventsIo = io.of('/api/v1/events');

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'super-apps-dev-secret';
const API_V1_INTERNAL_URL = new URL(process.env.API_V1_INTERNAL_URL || 'http://127.0.0.1:3001');
if (!['http:', 'https:'].includes(API_V1_INTERNAL_URL.protocol)) {
  throw new Error('API_V1_INTERNAL_URL must use HTTP or HTTPS.');
}

const tenantStore = loadStore();

const findTenantById = (tenantId) => findTenant(tenantStore, tenantId);
const findUserByEmailInStore = (email) => findUserByEmail(tenantStore, email);
const findUserByIdInStore = (userId) => findUserById(tenantStore, userId);
const makeId = (prefix) => generateId(prefix);
const normalizeSlug = (value) => slugify(value);

const requireAuth = createRequireAuth();
const requireTenantAccess = createRequireTenantAccess(tenantStore);
const requireRole = createRequireRole();
const requireFeature = createRequireFeature(tenantStore);

app.use(cors());
app.use(express.json());
app.use('/admin', express.static(path.join(__dirname, 'dist', 'admin')));
app.use(express.static(path.join(__dirname, 'public')));

app.post('/internal/realtime/tenant-update', (req, res) => {
  const token = req.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token || !req.body || typeof req.body !== 'object') {
    return res.status(401).json({ success: false });
  }

  try {
    const claims = jwt.verify(token, JWT_SECRET, { audience: 'super-apps-realtime' });
    const { tenantId, resource } = req.body;
    if (
      !claims
      || typeof claims !== 'object'
      || claims.purpose !== 'tenant-update'
      || claims.tenantId !== tenantId
      || claims.resource !== resource
      || typeof tenantId !== 'string'
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tenantId)
      || !['app-config', 'client-data', 'providers'].includes(resource)
    ) {
      return res.status(401).json({ success: false });
    }

    eventsIo.to(`tenant:${tenantId}`).emit('tenant:updated', { tenantId, resource });
    return res.send({ success: true });
  } catch {
    return res.status(401).json({ success: false });
  }
});

app.use('/api/v1', async (req, res) => {
  const requestId = req.get('x-request-id') || randomUUID();
  const headers = new Headers();
  for (const headerName of ['accept', 'authorization', 'content-type', 'x-request-id']) {
    const headerValue = req.get(headerName);
    if (headerValue) headers.set(headerName, headerValue);
  }
  const hasBody = !['GET', 'HEAD'].includes(req.method) && req.body !== undefined;
  const targetUrl = new URL(req.originalUrl, API_V1_INTERNAL_URL);

  try {
    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers,
      ...(hasBody ? { body: JSON.stringify(req.body) } : {})
    });
    for (const headerName of ['content-type', 'cache-control', 'retry-after', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset']) {
      const headerValue = upstream.headers.get(headerName);
      if (headerValue) res.set(headerName, headerValue);
    }
    res.status(upstream.status).send(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    console.error('Versioned API proxy request failed.', error);
    res.status(503).json({
      success: false,
      error: { code: 'API_UNAVAILABLE', message: 'A API versionada está temporariamente indisponível.' },
      requestId
    });
  }
});

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    status: 'online',
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

registerAuthRoutes(app, tenantStore, { buildToken });
registerTenantRoutes(app, {
  tenantStore,
  io,
  persistStore,
  requireAuth,
  requireTenantAccess,
  requireRole,
  requireFeature,
  makeId,
  normalizeSlug
});
registerClientRoutes(app, {
  tenantStore,
  requireAuth,
  requireTenantAccess,
  requireFeature,
  requireRole,
  persistStore,
  makeId
});

app.get(['/admin', '/admin/*'], (req, res, next) => {
  const adminIndex = path.join(__dirname, 'dist', 'admin', 'index.html');
  if (fs.existsSync(adminIndex)) {
    return res.sendFile(adminIndex);
  }
  return next();
});

io.on('connection', (socket) => {
  socket.on('joinTenant', (tenantId) => {
    if (tenantId) {
      socket.join(tenantId);
      socket.emit('tenant:joined', tenantId);
    }
  });

  socket.on('chat:message', (payload) => {
    const { tenantId, text, to = 'support' } = payload || {};
    if (!tenantId || !text || !text.trim()) {
      return;
    }

    const message = {
      id: `chat-${Date.now()}`,
      tenantId,
      from: 'client-app',
      to,
      text: text.trim(),
      createdAt: new Date().toISOString(),
      status: 'sent'
    };

    tenantStore.chats.push(message);
    persistStore();
    io.to(tenantId).emit('chat:message', message);
  });
});

const chatIo = io.of('/api/v1/chat');

app.post('/internal/realtime/chat-status', (req, res) => {
  const token = req.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token || !req.body || typeof req.body !== 'object') {
    return res.status(401).json({ success: false });
  }

  try {
    const claims = jwt.verify(token, JWT_SECRET, { audience: 'super-apps-realtime' });
    const { tenantId, conversationId, status } = req.body;
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (
      !claims
      || typeof claims !== 'object'
      || claims.purpose !== 'chat-status'
      || claims.tenantId !== tenantId
      || claims.conversationId !== conversationId
      || claims.status !== status
      || typeof tenantId !== 'string'
      || !uuidPattern.test(tenantId)
      || typeof conversationId !== 'string'
      || !uuidPattern.test(conversationId)
      || !['open', 'closed'].includes(status)
    ) {
      return res.status(401).json({ success: false });
    }

    const event = { tenantId, conversationId, status };
    chatIo.to(`chat:conversation:${tenantId}:${conversationId}`).emit('chat:status', event);
    chatIo.to(`chat:support:${tenantId}`).emit('chat:status', event);
    return res.send({ success: true });
  } catch {
    return res.status(401).json({ success: false });
  }
});

eventsIo.use(async (socket, next) => {
  const token = socket.handshake.auth?.token;
  if (typeof token !== 'string' || !token) {
    return next(new Error('Authentication is required for provider updates.'));
  }

  try {
    const response = await fetch(new URL('/api/v1/events/socket-context', API_V1_INTERNAL_URL), {
      headers: { authorization: `Bearer ${token}` }
    });
    const result = await response.json();
    const context = result?.data?.context;
    if (!response.ok || !result?.success || typeof context?.tenantId !== 'string') {
      return next(new Error('The session cannot receive provider updates.'));
    }
    socket.data.tenantContext = context;
    return next();
  } catch (error) {
    console.error('Provider update socket authentication failed.', error);
    return next(new Error('Provider updates are temporarily unavailable.'));
  }
});

eventsIo.on('connection', (socket) => {
  const { tenantId } = socket.data.tenantContext;
  socket.join(`tenant:${tenantId}`);
  socket.emit('tenant:ready', { tenantId });
  const sessionCheck = setInterval(async () => {
    try {
      const response = await fetch(new URL('/api/v1/events/socket-context', API_V1_INTERNAL_URL), {
        headers: { authorization: `Bearer ${socket.handshake.auth.token}` }
      });
      if (!response.ok) socket.disconnect(true);
    } catch (error) {
      console.error('Provider update socket session check failed.', error);
      socket.disconnect(true);
    }
  }, 60_000);
  socket.on('disconnect', () => clearInterval(sessionCheck));
});

chatIo.use(async (socket, next) => {
  const token = socket.handshake.auth?.token;
  if (typeof token !== 'string' || !token) {
    return next(new Error('A valid access token is required.'));
  }
  try {
    const response = await fetch(new URL('/api/v1/chat/socket-context', API_V1_INTERNAL_URL), {
      headers: { authorization: `Bearer ${token}` }
    });
    const result = await response.json();
    if (!response.ok || !result.success || !result.data?.context) {
      return next(new Error(result.error?.message || 'Live chat access was denied.'));
    }
    socket.data.chatContext = result.data.context;
    return next();
  } catch (error) {
    console.error('Live chat authentication request failed.', error);
    return next(new Error('Live chat authentication is temporarily unavailable.'));
  }
});

chatIo.on('connection', (socket) => {
  const context = socket.data.chatContext;
  const accessToken = socket.handshake.auth.token;
  if (context.role === 'CLIENT' && context.conversationId) {
    socket.join(`chat:conversation:${context.tenantId}:${context.conversationId}`);
  } else if (context.role !== 'CLIENT') {
    socket.join(`chat:support:${context.tenantId}`);
  }

  socket.on('chat:send', async (payload, acknowledge) => {
    const body = typeof payload?.body === 'string' ? payload.body.trim() : '';
    if (!body || body.length > 2000) {
      const error = { success: false, error: { message: 'Enter a message between 1 and 2000 characters.' } };
      socket.emit('chat:error', error);
      if (typeof acknowledge === 'function') acknowledge(error);
      return;
    }
    const conversationId = typeof payload?.conversationId === 'string' ? payload.conversationId : '';
    if (context.role !== 'CLIENT' && !conversationId) {
      const error = { success: false, error: { message: 'A conversation is required to send a support reply.' } };
      socket.emit('chat:error', error);
      if (typeof acknowledge === 'function') acknowledge(error);
      return;
    }
    const endpoint = context.role === 'CLIENT'
      ? '/api/v1/client/chat/messages'
      : `/api/v1/tenants/${encodeURIComponent(context.tenantId)}/chat/conversations/${encodeURIComponent(conversationId)}/messages`;
    try {
      const response = await fetch(new URL(endpoint, API_V1_INTERNAL_URL), {
        method: 'POST',
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ body })
      });
      const result = await response.json();
      if (!response.ok || !result.success || !result.data?.message || !result.data?.conversation) {
        if (response.status === 401) socket.emit('chat:auth-expired');
        const error = { success: false, error: { message: result.error?.message || 'The message could not be sent.' } };
        socket.emit('chat:error', error);
        if (typeof acknowledge === 'function') acknowledge(error);
        return;
      }
      const { conversation, message } = result.data;
      const event = { conversationId: conversation.id, tenantId: context.tenantId, conversation, message };
      const conversationRoom = `chat:conversation:${context.tenantId}:${conversation.id}`;
      if (context.role === 'CLIENT') socket.join(conversationRoom);
      chatIo.to(conversationRoom).emit('chat:message', event);
      chatIo.to(`chat:support:${context.tenantId}`).emit('chat:message', event);
      if (typeof acknowledge === 'function') acknowledge({ success: true, data: { conversation, message } });
    } catch (error) {
      console.error('Live chat message request failed.', error);
      const failure = { success: false, error: { message: 'Live chat is temporarily unavailable.' } };
      socket.emit('chat:error', failure);
      if (typeof acknowledge === 'function') acknowledge(failure);
    }
  });
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

server.listen(PORT, () => {
  console.log(`Super Apps SaaS ready at http://localhost:${PORT}`);
});
