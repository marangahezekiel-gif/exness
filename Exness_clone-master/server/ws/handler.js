class WSHandler {
  constructor(wss, marketData, tradingEngine, userStore) {
    this.wss = wss;
    this.market = marketData;
    this.trading = tradingEngine;
    this.userStore = userStore;
    this.clients = new Map();

    this.setupEvents();
  }

  setupEvents() {
    this.wss.on('connection', (ws) => {
      const clientId = Date.now().toString(36) + Math.random().toString(36).slice(2);
      const client = {
        id: clientId,
        ws,
        login: null,
        authenticated: false,
        subscriptions: new Map()
      };
      this.clients.set(clientId, client);

      this.send(ws, { type: 'connected', clientId });

      ws.on('message', (data) => {
        try {
          const msg = JSON.parse(data.toString());
          this.handleMessage(client, msg);
        } catch (e) {
          this.send(ws, { type: 'error', message: 'Invalid message format' });
        }
      });

      ws.on('close', () => {
        this.cleanup(client);
        this.clients.delete(clientId);
      });

      ws.on('error', () => {
        this.cleanup(client);
        this.clients.delete(clientId);
      });
    });

    // Broadcast position updates
    this.trading.on('positionUpdate', (position) => {
      this.broadcastToLogin(position.login, {
        type: 'position_update',
        position
      });
    });

    this.trading.on('positionOpened', (position) => {
      this.broadcastToLogin(position.login, {
        type: 'position_opened',
        position
      });
    });

    this.trading.on('positionClosed', (entry) => {
      this.broadcastToLogin(entry.login, {
        type: 'position_closed',
        trade: entry
      });
    });

    this.trading.on('orderPlaced', (order) => {
      this.broadcastToLogin(order.login, {
        type: 'order_placed',
        order
      });
    });

    this.trading.on('orderCancelled', (order) => {
      this.broadcastToLogin(order.login, {
        type: 'order_cancelled',
        order
      });
    });

    this.trading.on('orderTriggered', (order) => {
      this.broadcastToLogin(order.login, {
        type: 'order_triggered',
        order
      });
    });

    this.trading.on('accountUpdate', (account) => {
      this.broadcastToLogin(account.login, {
        type: 'account_update',
        account
      });
    });

    this.trading.on('balanceUpdate', (account) => {
      this.broadcastToLogin(account.login, {
        type: 'balance_update',
        account
      });
    });
  }

  handleMessage(client, msg) {
    const handlers = {
      // Authentication
      login: () => this.handleLogin(client, msg),
      logout: () => this.handleLogout(client),

      // Market data
      subscribe: () => this.handleSubscribe(client, msg),
      unsubscribe: () => this.handleUnsubscribe(client, msg),
      symbols: () => this.handleSymbols(client, msg),
      candles: () => this.handleCandles(client, msg),
      price: () => this.handlePrice(client, msg),
      market_watch: () => this.handleMarketWatch(client),

      // Trading
      open_position: () => this.handleOpenPosition(client, msg),
      close_position: () => this.handleClosePosition(client, msg),
      modify_position: () => this.handleModifyPosition(client, msg),
      place_order: () => this.handlePlaceOrder(client, msg),
      cancel_order: () => this.handleCancelOrder(client, msg),
      modify_order: () => this.handleModifyOrder(client, msg),

      // Account
      account_info: () => this.handleAccountInfo(client),
      positions: () => this.handlePositions(client),
      orders: () => this.handleOrders(client),
      history: () => this.handleHistory(client, msg),
      deposit: () => this.handleDeposit(client, msg),
      withdraw: () => this.handleWithdraw(client, msg),

      // Misc
      ping: () => this.send(client.ws, { type: 'pong', time: Date.now() }),
      brokers: () => this.handleBrokers(client),
    };

    const handler = handlers[msg.type || msg.cmd];
    if (handler) {
      handler();
    } else {
      this.send(client.ws, { type: 'error', message: `Unknown command: ${msg.type || msg.cmd}` });
    }
  }

  // ── Auth ──

  handleLogin(client, msg) {
    const { login, email, password, token, server, broker } = msg;

    let authResult;

    // Token-based reconnect
    if (token && this.userStore) {
      const validation = this.userStore.validateToken(token);
      if (validation.valid) {
        authResult = { success: true, login: validation.login, name: validation.name };
      } else {
        return this.send(client.ws, { type: 'login_error', message: 'Invalid or expired token' });
      }
    }
    // Password login
    else if ((login || email) && password && this.userStore) {
      authResult = this.userStore.authenticate({ login, email, password });
      if (authResult.error) {
        return this.send(client.ws, { type: 'login_error', message: authResult.error });
      }
    }
    // Fallback: no UserStore or bare login (backwards compat)
    else if (login) {
      authResult = { success: true, login: login.toString(), name: 'Demo User' };
    }
    else {
      return this.send(client.ws, { type: 'login_error', message: 'Login credentials required' });
    }

    client.login = authResult.login.toString();
    client.authenticated = true;
    client.server = server || '';
    client.broker = broker || '';

    // Set leverage from user profile if available
    const user = this.userStore ? this.userStore.getUser(client.login) : null;
    if (user && user.leverage) {
      const account = this.trading.getAccount(client.login);
      account.leverage = user.leverage;
    }

    const account = this.trading.getAccount(client.login);

    this.send(client.ws, {
      type: 'login_success',
      account,
      token: authResult.token || null,
      name: authResult.name || '',
      message: `Connected to MT5 account ${authResult.login}`
    });
  }

  handleLogout(client) {
    this.cleanup(client);
    client.login = null;
    client.authenticated = false;
    this.send(client.ws, { type: 'logged_out' });
  }

  // ── Market Data ──

  handleSubscribe(client, msg) {
    const { symbol } = msg;
    if (!symbol) return;

    const callback = (tick) => {
      if (client.ws.readyState === 1) {
        this.send(client.ws, { type: 'tick', ...tick });
      }
    };

    if (this.market.subscribe(symbol, callback)) {
      client.subscriptions.set(symbol, callback);
      this.send(client.ws, { type: 'subscribed', symbol });
    } else {
      this.send(client.ws, { type: 'error', message: `Symbol ${symbol} not found` });
    }
  }

  handleUnsubscribe(client, msg) {
    const { symbol } = msg;
    const callback = client.subscriptions.get(symbol);
    if (callback) {
      this.market.unsubscribe(symbol, callback);
      client.subscriptions.delete(symbol);
    }
    this.send(client.ws, { type: 'unsubscribed', symbol });
  }

  handleSymbols(client, msg) {
    const category = msg.category || null;
    const symbols = category
      ? this.market.getSymbolsByCategory(category)
      : this.market.getSymbols();

    this.send(client.ws, { type: 'symbols', symbols });
  }

  handleCandles(client, msg) {
    const { symbol, timeframe, count } = msg;
    const candles = this.market.generateCandles(symbol, timeframe || 'M1', count || 100);
    this.send(client.ws, { type: 'candles', symbol, timeframe: timeframe || 'M1', candles });
  }

  handlePrice(client, msg) {
    const price = this.market.getPrice(msg.symbol);
    if (price) {
      this.send(client.ws, { type: 'price', ...price });
    } else {
      this.send(client.ws, { type: 'error', message: `Symbol ${msg.symbol} not found` });
    }
  }

  handleMarketWatch(client) {
    const prices = this.market.getAllPrices();
    this.send(client.ws, { type: 'market_watch', prices });
  }

  // ── Trading ──

  requireAuth(client) {
    if (!client.authenticated) {
      this.send(client.ws, { type: 'error', message: 'Not authenticated' });
      return false;
    }
    return true;
  }

  handleOpenPosition(client, msg) {
    if (!this.requireAuth(client)) return;
    const result = this.trading.openPosition(client.login, { ...msg, type: msg.action || msg.type });
    if (result.error) {
      this.send(client.ws, { type: 'trade_error', message: result.error });
    } else {
      this.send(client.ws, { type: 'trade_success', position: result });
    }
  }

  handleClosePosition(client, msg) {
    if (!this.requireAuth(client)) return;
    const result = this.trading.closePosition(msg.id);
    if (result.error) {
      this.send(client.ws, { type: 'trade_error', message: result.error });
    } else {
      this.send(client.ws, { type: 'close_success', trade: result });
    }
  }

  handleModifyPosition(client, msg) {
    if (!this.requireAuth(client)) return;
    const result = this.trading.modifyPosition(msg.id, msg);
    if (result.error) {
      this.send(client.ws, { type: 'error', message: result.error });
    } else {
      this.send(client.ws, { type: 'modify_success', position: result });
    }
  }

  handlePlaceOrder(client, msg) {
    if (!this.requireAuth(client)) return;
    const result = this.trading.placePendingOrder(client.login, { ...msg, type: msg.orderType || msg.type });
    if (result.error) {
      this.send(client.ws, { type: 'trade_error', message: result.error });
    } else {
      this.send(client.ws, { type: 'order_success', order: result });
    }
  }

  handleCancelOrder(client, msg) {
    if (!this.requireAuth(client)) return;
    const result = this.trading.cancelOrder(msg.id);
    if (result.error) {
      this.send(client.ws, { type: 'error', message: result.error });
    } else {
      this.send(client.ws, { type: 'cancel_success', order: result });
    }
  }

  handleModifyOrder(client, msg) {
    if (!this.requireAuth(client)) return;
    const result = this.trading.modifyOrder(msg.id, msg);
    if (result.error) {
      this.send(client.ws, { type: 'error', message: result.error });
    } else {
      this.send(client.ws, { type: 'modify_success', order: result });
    }
  }

  // ── Account ──

  handleAccountInfo(client) {
    if (!this.requireAuth(client)) return;
    const account = this.trading.getAccount(client.login);
    this.send(client.ws, { type: 'account_info', account });
  }

  handlePositions(client) {
    if (!this.requireAuth(client)) return;
    const positions = this.trading.getPositions(client.login);
    this.send(client.ws, { type: 'positions', positions });
  }

  handleOrders(client) {
    if (!this.requireAuth(client)) return;
    const orders = this.trading.getOrders(client.login);
    this.send(client.ws, { type: 'orders', orders });
  }

  handleHistory(client, msg) {
    if (!this.requireAuth(client)) return;
    const history = this.trading.getHistory(client.login, msg.limit || 50);
    this.send(client.ws, { type: 'history', history });
  }

  handleDeposit(client, msg) {
    if (!this.requireAuth(client)) return;
    const amount = parseFloat(msg.amount);
    if (!amount || amount <= 0) {
      return this.send(client.ws, { type: 'error', message: 'Invalid amount' });
    }
    const account = this.trading.deposit(client.login, amount);
    this.send(client.ws, { type: 'deposit_success', account });
  }

  handleWithdraw(client, msg) {
    if (!this.requireAuth(client)) return;
    const amount = parseFloat(msg.amount);
    if (!amount || amount <= 0) {
      return this.send(client.ws, { type: 'error', message: 'Invalid amount' });
    }
    const result = this.trading.withdraw(client.login, amount);
    if (result.error) {
      this.send(client.ws, { type: 'error', message: result.error });
    } else {
      this.send(client.ws, { type: 'withdraw_success', account: result });
    }
  }

  // ── Brokers ──

  handleBrokers(client) {
    const brokers = [
      { name: 'Exness-MT5', servers: ['mt5-real01.exness.com:443', 'mt5-real02.exness.com:443', 'mt5-demo01.exness.com:443'] },
      { name: 'Exness Technologies Ltd', servers: ['mt5-real15.exness.com:443', 'mt5-demo.exness.com:443'] },
      { name: 'Deriv-Server', servers: ['green.derivws.com:443', 'blue.derivws.com:443'] },
      { name: 'Deriv-Demo', servers: ['green.derivws.com:443'] },
      { name: 'ICMarkets-MT5', servers: ['mt5-real01.icmarkets.com:443', 'mt5-demo01.icmarkets.com:443'] },
      { name: 'XM-MT5', servers: ['mt5-real01.xm.com:443', 'mt5-demo01.xm.com:443'] },
      { name: 'FXTM-MT5', servers: ['mt5-real01.forextime.com:443', 'mt5-demo.forextime.com:443'] },
    ];
    this.send(client.ws, { type: 'brokers', brokers });
  }

  // ── Utility ──

  send(ws, data) {
    if (ws.readyState === 1) {
      ws.send(JSON.stringify(data));
    }
  }

  broadcastToLogin(login, data) {
    for (const [_, client] of this.clients) {
      if (client.login === login && client.ws.readyState === 1) {
        this.send(client.ws, data);
      }
    }
  }

  cleanup(client) {
    for (const [symbol, callback] of client.subscriptions) {
      this.market.unsubscribe(symbol, callback);
    }
    client.subscriptions.clear();
  }
}

module.exports = WSHandler;
