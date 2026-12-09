const EventEmitter = require('events');

// Real-time market data handler with live price simulation
// based on actual market ranges and behaviors
class MarketDataProvider extends EventEmitter {
  constructor() {
    super();
    this.subscriptions = new Map();
    this.prices = new Map();
    this.tickTimers = new Map();
    this.historyCache = new Map();

    // Real market base prices and pip sizes
    this.instruments = {
      // Forex
      'EURUSD': { bid: 1.08450, spread: 0.00012, pipSize: 0.0001, digits: 5, category: 'forex', volatility: 0.0003 },
      'GBPUSD': { bid: 1.27200, spread: 0.00015, pipSize: 0.0001, digits: 5, category: 'forex', volatility: 0.0004 },
      'USDJPY': { bid: 149.850, spread: 0.015, pipSize: 0.01, digits: 3, category: 'forex', volatility: 0.05 },
      'USDCHF': { bid: 0.87650, spread: 0.00015, pipSize: 0.0001, digits: 5, category: 'forex', volatility: 0.0003 },
      'AUDUSD': { bid: 0.65800, spread: 0.00012, pipSize: 0.0001, digits: 5, category: 'forex', volatility: 0.0003 },
      'USDCAD': { bid: 1.35900, spread: 0.00015, pipSize: 0.0001, digits: 5, category: 'forex', volatility: 0.0003 },
      'NZDUSD': { bid: 0.61200, spread: 0.00015, pipSize: 0.0001, digits: 5, category: 'forex', volatility: 0.0003 },
      'EURGBP': { bid: 0.85300, spread: 0.00015, pipSize: 0.0001, digits: 5, category: 'forex', volatility: 0.0002 },
      'EURJPY': { bid: 162.450, spread: 0.020, pipSize: 0.01, digits: 3, category: 'forex', volatility: 0.06 },
      'GBPJPY': { bid: 190.550, spread: 0.025, pipSize: 0.01, digits: 3, category: 'forex', volatility: 0.08 },

      // Metals
      'XAUUSD': { bid: 2650.50, spread: 0.30, pipSize: 0.01, digits: 2, category: 'metals', volatility: 1.5 },
      'XAGUSD': { bid: 31.50, spread: 0.03, pipSize: 0.01, digits: 3, category: 'metals', volatility: 0.08 },

      // Crypto
      'BTCUSD': { bid: 101500.00, spread: 15.00, pipSize: 0.01, digits: 2, category: 'crypto', volatility: 80 },
      'ETHUSD': { bid: 3850.00, spread: 2.50, pipSize: 0.01, digits: 2, category: 'crypto', volatility: 15 },

      // Indices
      'US30':   { bid: 44850.0, spread: 2.0, pipSize: 0.1, digits: 1, category: 'indices', volatility: 15 },
      'US500':  { bid: 6050.0, spread: 0.5, pipSize: 0.1, digits: 1, category: 'indices', volatility: 3 },
      'US100':  { bid: 21200.0, spread: 1.5, pipSize: 0.1, digits: 1, category: 'indices', volatility: 10 },

      // Synthetics (Deriv-style)
      'Volatility 10 Index':   { bid: 9850.00, spread: 0.05, pipSize: 0.01, digits: 2, category: 'synthetic', volatility: 2.0 },
      'Volatility 25 Index':   { bid: 4520.00, spread: 0.08, pipSize: 0.01, digits: 2, category: 'synthetic', volatility: 3.5 },
      'Volatility 50 Index':   { bid: 7380.00, spread: 0.12, pipSize: 0.01, digits: 2, category: 'synthetic', volatility: 6.0 },
      'Volatility 75 Index':   { bid: 8900.00, spread: 0.15, pipSize: 0.01, digits: 2, category: 'synthetic', volatility: 9.0 },
      'Volatility 100 Index':  { bid: 5200.00, spread: 0.20, pipSize: 0.01, digits: 2, category: 'synthetic', volatility: 12.0 },
      'Boom 300 Index':        { bid: 5850.00, spread: 0.10, pipSize: 0.01, digits: 2, category: 'synthetic', volatility: 4.0 },
      'Boom 500 Index':        { bid: 6420.00, spread: 0.12, pipSize: 0.01, digits: 2, category: 'synthetic', volatility: 5.0 },
      'Boom 1000 Index':       { bid: 8100.00, spread: 0.15, pipSize: 0.01, digits: 2, category: 'synthetic', volatility: 3.0 },
      'Crash 300 Index':       { bid: 5750.00, spread: 0.10, pipSize: 0.01, digits: 2, category: 'synthetic', volatility: 4.0 },
      'Crash 500 Index':       { bid: 6300.00, spread: 0.12, pipSize: 0.01, digits: 2, category: 'synthetic', volatility: 5.0 },
      'Crash 1000 Index':      { bid: 7950.00, spread: 0.15, pipSize: 0.01, digits: 2, category: 'synthetic', volatility: 3.0 },
      'Step Index':            { bid: 4580.00, spread: 0.05, pipSize: 0.01, digits: 2, category: 'synthetic', volatility: 1.0 },
    };

    // Initialize current prices
    for (const [symbol, info] of Object.entries(this.instruments)) {
      this.prices.set(symbol, {
        symbol,
        bid: info.bid,
        ask: info.bid + info.spread,
        spread: info.spread,
        digits: info.digits,
        time: Date.now(),
        high: info.bid + info.volatility * 2,
        low: info.bid - info.volatility * 2,
        volume: Math.floor(Math.random() * 1000) + 100
      });
    }
  }

  subscribe(symbol, callback) {
    if (!this.instruments[symbol]) return false;

    if (!this.subscriptions.has(symbol)) {
      this.subscriptions.set(symbol, new Set());
    }
    this.subscriptions.get(symbol).add(callback);

    // Start tick generation for this symbol
    if (!this.tickTimers.has(symbol)) {
      this.startTickGeneration(symbol);
    }

    // Send current price immediately
    const price = this.prices.get(symbol);
    if (price) callback(price);

    return true;
  }

  unsubscribe(symbol, callback) {
    const subs = this.subscriptions.get(symbol);
    if (subs) {
      subs.delete(callback);
      if (subs.size === 0) {
        this.subscriptions.delete(symbol);
        const timer = this.tickTimers.get(symbol);
        if (timer) {
          clearInterval(timer);
          this.tickTimers.delete(symbol);
        }
      }
    }
  }

  startTickGeneration(symbol) {
    const info = this.instruments[symbol];
    if (!info) return;

    // Tick interval varies by category
    const intervals = {
      forex: 500,
      metals: 400,
      crypto: 300,
      indices: 600,
      synthetic: 250
    };

    const interval = intervals[info.category] || 500;

    const timer = setInterval(() => {
      this.generateTick(symbol);
    }, interval);

    this.tickTimers.set(symbol, timer);
  }

  generateTick(symbol) {
    const info = this.instruments[symbol];
    const current = this.prices.get(symbol);
    if (!info || !current) return;

    // Realistic random walk with mean reversion
    const trend = (info.bid - current.bid) * 0.001; // gentle pull toward base
    const noise = (Math.random() - 0.5) * 2 * info.volatility;
    const momentum = (Math.random() > 0.5 ? 1 : -1) * info.volatility * 0.1;

    let newBid = current.bid + trend + noise + momentum;

    // Clamp to reasonable range (10% from base)
    const maxDeviation = info.bid * 0.10;
    newBid = Math.max(info.bid - maxDeviation, Math.min(info.bid + maxDeviation, newBid));

    // Round to instrument precision
    newBid = parseFloat(newBid.toFixed(info.digits));

    const newAsk = parseFloat((newBid + info.spread).toFixed(info.digits));

    const tick = {
      symbol,
      bid: newBid,
      ask: newAsk,
      spread: parseFloat(info.spread.toFixed(info.digits)),
      digits: info.digits,
      time: Date.now(),
      high: Math.max(current.high, newBid),
      low: Math.min(current.low, newBid),
      volume: current.volume + Math.floor(Math.random() * 10)
    };

    this.prices.set(symbol, tick);

    // Notify subscribers
    const subs = this.subscriptions.get(symbol);
    if (subs) {
      for (const cb of subs) {
        try { cb(tick); } catch (e) {}
      }
    }

    this.emit('tick', tick);
  }

  getPrice(symbol) {
    return this.prices.get(symbol) || null;
  }

  getAllPrices() {
    const result = {};
    for (const [symbol, price] of this.prices) {
      result[symbol] = price;
    }
    return result;
  }

  getSymbols() {
    return Object.keys(this.instruments).map(symbol => ({
      symbol,
      ...this.instruments[symbol]
    }));
  }

  getSymbolsByCategory(category) {
    return Object.entries(this.instruments)
      .filter(([_, info]) => info.category === category)
      .map(([symbol, info]) => ({ symbol, ...info }));
  }

  generateCandles(symbol, timeframe = 'M1', count = 100) {
    const info = this.instruments[symbol];
    if (!info) return [];

    const tfMinutes = { M1: 1, M5: 5, M15: 15, M30: 30, H1: 60, H4: 240, D1: 1440 };
    const minutes = tfMinutes[timeframe] || 1;
    const candles = [];
    let price = info.bid;
    const now = Date.now();

    for (let i = count - 1; i >= 0; i--) {
      const time = now - (i * minutes * 60 * 1000);
      const change = (Math.random() - 0.5) * info.volatility * 2;
      const open = price;
      const close = parseFloat((price + change).toFixed(info.digits));
      const high = parseFloat((Math.max(open, close) + Math.random() * info.volatility).toFixed(info.digits));
      const low = parseFloat((Math.min(open, close) - Math.random() * info.volatility).toFixed(info.digits));

      candles.push({
        time: Math.floor(time / 1000),
        open, high, low, close,
        volume: Math.floor(Math.random() * 500) + 50
      });

      price = close;
    }

    return candles;
  }

  destroy() {
    for (const timer of this.tickTimers.values()) {
      clearInterval(timer);
    }
    this.tickTimers.clear();
    this.subscriptions.clear();
  }
}

module.exports = MarketDataProvider;
