require('dotenv').config();
const http = require('http');
const path = require('path');
const express = require('express');
const cors = require('cors');
const { WebSocketServer } = require('ws');
const MarketDataProvider = require('./mt5/market');
const TradingEngine = require('./mt5/trading');
const WSHandler = require('./ws/handler');
const UserStore = require('./auth/users');

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors({
  origin: process.env.FRONTEND_URL || '*',
  credentials: true
}));
app.use(express.json());

// ── Serve static frontend build ──
const frontendPath = path.join(__dirname, '..', 'out');
app.use(express.static(frontendPath));

// ── Health check ──
app.get('/', (req, res) => {
  res.json({
    name: 'Exness MT5 Server',
    status: 'running',
    version: '1.0.0',
    uptime: process.uptime(),
    connections: wss ? wss.clients.size : 0,
    symbols: marketData ? marketData.getSymbols().length : 0
  });
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', time: Date.now() });
});

// ── Auth endpoints ──

app.post('/api/register', (req, res) => {
  const { name, email, password, phone, country } = req.body;
  const result = userStore.register({ name, email, password, phone, country });
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  res.json(result);
});

app.post('/api/login', (req, res) => {
  const { login, email, password } = req.body;
  const result = userStore.authenticate({ login, email, password });
  if (result.error) {
    return res.status(401).json({ error: result.error });
  }
  res.json(result);
});

app.post('/api/logout', (req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (token) userStore.revokeToken(token);
  res.json({ success: true });
});

app.get('/api/me', (req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'Token required' });
  const validation = userStore.validateToken(token);
  if (!validation.valid) return res.status(401).json({ error: 'Invalid token' });
  const user = userStore.getUser(validation.login);
  res.json(user);
});

app.put('/api/me', (req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'Token required' });
  const validation = userStore.validateToken(token);
  if (!validation.valid) return res.status(401).json({ error: 'Invalid token' });
  const result = userStore.updateUser(validation.login, req.body);
  if (result.error) return res.status(400).json(result);
  res.json({ success: true });
});

// ── Admin middleware ──
function requireAdmin(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'Token required' });
  const check = userStore.isAdminToken(token);
  if (!check.valid) return res.status(403).json({ error: 'Admin access required' });
  req.adminLogin = check.login;
  next();
}

// ── Admin endpoints ──

app.get('/api/admin/users', requireAdmin, (req, res) => {
  res.json({ users: userStore.listUsers() });
});

app.get('/api/admin/users/:login', requireAdmin, (req, res) => {
  const user = userStore.getUser(req.params.login);
  if (!user) return res.status(404).json({ error: 'User not found' });
  // Also include trading data
  const account = tradingEngine.getAccount(req.params.login);
  const positions = tradingEngine.getPositions(req.params.login);
  const history = tradingEngine.getHistory(req.params.login, 100);
  res.json({ user, account, positions, history });
});

app.put('/api/admin/users/:login', requireAdmin, (req, res) => {
  const result = userStore.updateUser(req.params.login, req.body);
  if (result.error) return res.status(400).json(result);
  res.json({ success: true });
});

app.delete('/api/admin/users/:login', requireAdmin, (req, res) => {
  const result = userStore.deleteUser(req.params.login);
  if (result.error) return res.status(400).json(result);
  res.json({ success: true });
});

app.post('/api/admin/users/:login/role', requireAdmin, (req, res) => {
  const result = userStore.setRole(req.params.login, req.body.role);
  if (result.error) return res.status(400).json(result);
  res.json({ success: true });
});

app.post('/api/admin/users/:login/deposit', requireAdmin, (req, res) => {
  const amount = parseFloat(req.body.amount);
  if (!amount || amount <= 0) return res.status(400).json({ error: 'Invalid amount' });
  const account = tradingEngine.deposit(req.params.login, amount);
  res.json({ success: true, account });
});

app.post('/api/admin/users/:login/withdraw', requireAdmin, (req, res) => {
  const amount = parseFloat(req.body.amount);
  if (!amount || amount <= 0) return res.status(400).json({ error: 'Invalid amount' });
  const result = tradingEngine.withdraw(req.params.login, amount);
  if (result.error) return res.status(400).json(result);
  res.json({ success: true, account: result });
});

// ── REST endpoints for basic queries ──
app.get('/api/symbols', (req, res) => {
  const category = req.query.category;
  const symbols = category
    ? marketData.getSymbolsByCategory(category)
    : marketData.getSymbols();
  res.json({ symbols });
});

app.get('/api/price/:symbol', (req, res) => {
  const price = marketData.getPrice(req.params.symbol);
  if (price) {
    res.json(price);
  } else {
    res.status(404).json({ error: 'Symbol not found' });
  }
});

app.get('/api/candles/:symbol', (req, res) => {
  const { timeframe, count } = req.query;
  const candles = marketData.generateCandles(
    req.params.symbol,
    timeframe || 'M1',
    parseInt(count) || 100
  );
  res.json({ symbol: req.params.symbol, timeframe: timeframe || 'M1', candles });
});

app.get('/api/brokers', (req, res) => {
  res.json({
    brokers: [
      { name: 'Exness-MT5', servers: ['mt5-real01.exness.com:443', 'mt5-real02.exness.com:443', 'mt5-demo01.exness.com:443'] },
      { name: 'Exness Technologies Ltd', servers: ['mt5-real15.exness.com:443', 'mt5-demo.exness.com:443'] },
      { name: 'Deriv-Server', servers: ['green.derivws.com:443', 'blue.derivws.com:443'] },
      { name: 'Deriv-Demo', servers: ['green.derivws.com:443'] },
      { name: 'ICMarkets-MT5', servers: ['mt5-real01.icmarkets.com:443', 'mt5-demo01.icmarkets.com:443'] },
      { name: 'XM-MT5', servers: ['mt5-real01.xm.com:443', 'mt5-demo01.xm.com:443'] },
      { name: 'FXTM-MT5', servers: ['mt5-real01.forextime.com:443', 'mt5-demo.forextime.com:443'] },
    ]
  });
});

// ── Create HTTP server ──
const server = http.createServer(app);

// ── WebSocket server ──
const wss = new WebSocketServer({ server, path: '/ws' });

// ── Initialize services ──
const userStore = new UserStore();
const marketData = new MarketDataProvider();
const tradingEngine = new TradingEngine(marketData);
const wsHandler = new WSHandler(wss, marketData, tradingEngine, userStore);

console.log(`MT5 Server initialized with ${marketData.getSymbols().length} symbols`);

// ── Start server ──
server.listen(PORT, () => {
  console.log(`\n========================================`);
  console.log(`  Exness MT5 Server v1.0.0`);
  console.log(`  HTTP:  http://localhost:${PORT}`);
  console.log(`  WS:    ws://localhost:${PORT}/ws`);
  console.log(`  Symbols: ${marketData.getSymbols().length}`);
  console.log(`========================================\n`);
});

// ── Graceful shutdown ──
process.on('SIGTERM', () => {
  console.log('Shutting down...');
  marketData.destroy();
  wss.close();
  server.close();
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('Shutting down...');
  marketData.destroy();
  wss.close();
  server.close();
  process.exit(0);
});
