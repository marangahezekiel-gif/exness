const EventEmitter = require('events');

class TradingEngine extends EventEmitter {
  constructor(marketData) {
    super();
    this.marketData = marketData;
    this.positions = new Map();
    this.orders = new Map();
    this.history = [];
    this.positionId = 1000;
    this.orderId = 5000;
    this.accounts = new Map();

    // Update P&L on every tick
    this.marketData.on('tick', (tick) => {
      this.updatePositionPnL(tick);
    });
  }

  createAccount(login) {
    const account = {
      login,
      balance: 10000.00,
      equity: 10000.00,
      margin: 0,
      freeMargin: 10000.00,
      profit: 0,
      leverage: 100,
      currency: 'USD'
    };
    this.accounts.set(login, account);
    return account;
  }

  getAccount(login) {
    return this.accounts.get(login) || this.createAccount(login);
  }

  deposit(login, amount) {
    const account = this.getAccount(login);
    account.balance += amount;
    account.equity += amount;
    account.freeMargin += amount;

    this.history.push({
      id: ++this.positionId,
      type: 'deposit',
      amount,
      time: Date.now(),
      login
    });

    this.emit('balanceUpdate', account);
    return account;
  }

  withdraw(login, amount) {
    const account = this.getAccount(login);
    if (amount > account.freeMargin) {
      return { error: 'Insufficient free margin' };
    }

    account.balance -= amount;
    account.equity -= amount;
    account.freeMargin -= amount;

    this.history.push({
      id: ++this.positionId,
      type: 'withdrawal',
      amount: -amount,
      time: Date.now(),
      login
    });

    this.emit('balanceUpdate', account);
    return account;
  }

  openPosition(login, params) {
    const { symbol, type, volume, sl, tp } = params;
    const price = this.marketData.getPrice(symbol);
    if (!price) return { error: `Symbol ${symbol} not found` };

    const account = this.getAccount(login);
    const openPrice = type === 'buy' ? price.ask : price.bid;

    // Calculate margin
    const marginRequired = (volume * 100000 * openPrice) / account.leverage;
    if (marginRequired > account.freeMargin) {
      return { error: 'Insufficient margin' };
    }

    const position = {
      id: ++this.positionId,
      symbol,
      type,
      volume: parseFloat(volume),
      openPrice,
      currentPrice: type === 'buy' ? price.bid : price.ask,
      sl: sl ? parseFloat(sl) : 0,
      tp: tp ? parseFloat(tp) : 0,
      profit: 0,
      swap: 0,
      commission: parseFloat((-volume * 3.5).toFixed(2)),
      openTime: Date.now(),
      login,
      magic: 0,
      comment: ''
    };

    this.positions.set(position.id, position);

    // Update account
    account.margin += marginRequired;
    account.freeMargin -= marginRequired;
    this.recalculateAccount(login);

    // Subscribe to price updates for this symbol
    this.marketData.subscribe(symbol, () => {});

    this.emit('positionOpened', position);
    return position;
  }

  closePosition(positionId) {
    const position = this.positions.get(positionId);
    if (!position) return { error: 'Position not found' };

    const price = this.marketData.getPrice(position.symbol);
    if (!price) return { error: 'No price available' };

    const closePrice = position.type === 'buy' ? price.bid : price.ask;

    // Calculate final P&L
    let profit;
    if (position.type === 'buy') {
      profit = (closePrice - position.openPrice) * position.volume * 100000;
    } else {
      profit = (position.openPrice - closePrice) * position.volume * 100000;
    }

    // Adjust for JPY pairs
    if (position.symbol.includes('JPY')) {
      profit = profit / 100;
    }

    profit = parseFloat(profit.toFixed(2));

    const historyEntry = {
      ...position,
      closePrice,
      closeTime: Date.now(),
      profit,
      netProfit: profit + position.commission + position.swap
    };

    this.history.push(historyEntry);
    this.positions.delete(positionId);

    // Update account
    const account = this.getAccount(position.login);
    account.balance += profit + position.commission + position.swap;
    this.recalculateAccount(position.login);

    this.emit('positionClosed', historyEntry);
    return historyEntry;
  }

  modifyPosition(positionId, params) {
    const position = this.positions.get(positionId);
    if (!position) return { error: 'Position not found' };

    if (params.sl !== undefined) position.sl = parseFloat(params.sl);
    if (params.tp !== undefined) position.tp = parseFloat(params.tp);

    this.emit('positionModified', position);
    return position;
  }

  placePendingOrder(login, params) {
    const { symbol, type, volume, price, sl, tp } = params;
    const account = this.getAccount(login);

    const order = {
      id: ++this.orderId,
      symbol,
      type, // buy_limit, sell_limit, buy_stop, sell_stop
      volume: parseFloat(volume),
      price: parseFloat(price),
      sl: sl ? parseFloat(sl) : 0,
      tp: tp ? parseFloat(tp) : 0,
      openTime: Date.now(),
      login,
      status: 'pending'
    };

    this.orders.set(order.id, order);
    this.emit('orderPlaced', order);
    return order;
  }

  cancelOrder(orderId) {
    const order = this.orders.get(orderId);
    if (!order) return { error: 'Order not found' };

    order.status = 'cancelled';
    this.orders.delete(orderId);
    this.emit('orderCancelled', order);
    return order;
  }

  modifyOrder(orderId, params) {
    const order = this.orders.get(orderId);
    if (!order) return { error: 'Order not found' };

    if (params.price !== undefined) order.price = parseFloat(params.price);
    if (params.sl !== undefined) order.sl = parseFloat(params.sl);
    if (params.tp !== undefined) order.tp = parseFloat(params.tp);
    if (params.volume !== undefined) order.volume = parseFloat(params.volume);

    this.emit('orderModified', order);
    return order;
  }

  updatePositionPnL(tick) {
    for (const [id, position] of this.positions) {
      if (position.symbol !== tick.symbol) continue;

      const closePrice = position.type === 'buy' ? tick.bid : tick.ask;
      position.currentPrice = closePrice;

      let profit;
      if (position.type === 'buy') {
        profit = (closePrice - position.openPrice) * position.volume * 100000;
      } else {
        profit = (position.openPrice - closePrice) * position.volume * 100000;
      }

      if (position.symbol.includes('JPY')) {
        profit = profit / 100;
      }

      position.profit = parseFloat(profit.toFixed(2));

      // Check SL/TP
      if (position.sl > 0) {
        if ((position.type === 'buy' && closePrice <= position.sl) ||
            (position.type === 'sell' && closePrice >= position.sl)) {
          this.closePosition(id);
          continue;
        }
      }
      if (position.tp > 0) {
        if ((position.type === 'buy' && closePrice >= position.tp) ||
            (position.type === 'sell' && closePrice <= position.tp)) {
          this.closePosition(id);
          continue;
        }
      }

      this.emit('positionUpdate', position);
    }

    // Check pending orders
    for (const [id, order] of this.orders) {
      if (order.symbol !== tick.symbol) continue;

      let trigger = false;
      if (order.type === 'buy_limit' && tick.ask <= order.price) trigger = true;
      if (order.type === 'sell_limit' && tick.bid >= order.price) trigger = true;
      if (order.type === 'buy_stop' && tick.ask >= order.price) trigger = true;
      if (order.type === 'sell_stop' && tick.bid <= order.price) trigger = true;

      if (trigger) {
        this.orders.delete(id);
        const type = order.type.includes('buy') ? 'buy' : 'sell';
        this.openPosition(order.login, {
          symbol: order.symbol,
          type,
          volume: order.volume,
          sl: order.sl,
          tp: order.tp
        });
        this.emit('orderTriggered', order);
      }
    }
  }

  recalculateAccount(login) {
    const account = this.getAccount(login);
    let totalProfit = 0;
    let totalMargin = 0;

    for (const [_, position] of this.positions) {
      if (position.login !== login) continue;
      totalProfit += position.profit + position.commission + position.swap;

      const price = this.marketData.getPrice(position.symbol);
      if (price) {
        const posPrice = position.type === 'buy' ? price.ask : price.bid;
        totalMargin += (position.volume * 100000 * posPrice) / account.leverage;
      }
    }

    account.profit = parseFloat(totalProfit.toFixed(2));
    account.equity = parseFloat((account.balance + totalProfit).toFixed(2));
    account.margin = parseFloat(totalMargin.toFixed(2));
    account.freeMargin = parseFloat((account.equity - account.margin).toFixed(2));

    this.emit('accountUpdate', account);
    return account;
  }

  getPositions(login) {
    const result = [];
    for (const [_, pos] of this.positions) {
      if (pos.login === login) result.push(pos);
    }
    return result;
  }

  getOrders(login) {
    const result = [];
    for (const [_, order] of this.orders) {
      if (order.login === login) result.push(order);
    }
    return result;
  }

  getHistory(login, limit = 50) {
    return this.history
      .filter(h => h.login === login)
      .slice(-limit);
  }
}

module.exports = TradingEngine;
