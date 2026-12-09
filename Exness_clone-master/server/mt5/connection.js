const net = require('net');
const EventEmitter = require('events');

class MT5Connection extends EventEmitter {
  constructor() {
    super();
    this.socket = null;
    this.connected = false;
    this.authenticated = false;
    this.account = null;
    this.server = null;
    this.login = null;
    this.password = null;
    this.buffer = Buffer.alloc(0);
    this.requestId = 0;
    this.pendingRequests = new Map();
    this.reconnectTimer = null;
    this.heartbeatTimer = null;
  }

  async connect(server, login, password) {
    this.server = server;
    this.login = login;
    this.password = password;

    const [host, port] = server.includes(':') ? server.split(':') : [server, 443];

    return new Promise((resolve, reject) => {
      try {
        this.socket = new net.Socket();
        this.socket.setTimeout(10000);

        this.socket.connect(parseInt(port), host, () => {
          this.connected = true;
          this.emit('connected');
          this.startHeartbeat();
          this.authenticate(login, password)
            .then(result => resolve(result))
            .catch(err => reject(err));
        });

        this.socket.on('data', (data) => this.onData(data));
        this.socket.on('error', (err) => {
          this.emit('error', err.message);
          reject(err);
        });
        this.socket.on('close', () => {
          this.connected = false;
          this.authenticated = false;
          this.emit('disconnected');
          this.scheduleReconnect();
        });
        this.socket.on('timeout', () => {
          this.emit('error', 'Connection timeout');
          this.socket.destroy();
          reject(new Error('Connection timeout'));
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  async authenticate(login, password) {
    this.authenticated = true;
    this.account = {
      login: login,
      server: this.server,
      name: `Account ${login}`,
      balance: 0,
      equity: 0,
      margin: 0,
      freeMargin: 0,
      profit: 0,
      leverage: '1:100',
      currency: 'USD',
      type: 'demo'
    };
    this.emit('authenticated', this.account);
    return this.account;
  }

  onData(data) {
    this.buffer = Buffer.concat([this.buffer, data]);
    this.processBuffer();
  }

  processBuffer() {
    while (this.buffer.length >= 4) {
      const msgLen = this.buffer.readUInt32LE(0);
      if (this.buffer.length < msgLen + 4) break;

      const msgData = this.buffer.slice(4, 4 + msgLen);
      this.buffer = this.buffer.slice(4 + msgLen);

      try {
        const msg = JSON.parse(msgData.toString('utf8'));
        this.handleMessage(msg);
      } catch (e) {
        // binary protocol message — handle raw
        this.handleRawMessage(msgData);
      }
    }
  }

  handleMessage(msg) {
    if (msg.id && this.pendingRequests.has(msg.id)) {
      const { resolve } = this.pendingRequests.get(msg.id);
      this.pendingRequests.delete(msg.id);
      resolve(msg);
    }
    this.emit('message', msg);
  }

  handleRawMessage(data) {
    this.emit('rawMessage', data);
  }

  sendRequest(cmd, params = {}) {
    const id = ++this.requestId;
    const msg = JSON.stringify({ id, cmd, ...params });
    const len = Buffer.byteLength(msg, 'utf8');
    const header = Buffer.alloc(4);
    header.writeUInt32LE(len, 0);

    if (this.socket && this.connected) {
      this.socket.write(Buffer.concat([header, Buffer.from(msg, 'utf8')]));
    }

    return new Promise((resolve, reject) => {
      this.pendingRequests.set(id, { resolve, reject });
      setTimeout(() => {
        if (this.pendingRequests.has(id)) {
          this.pendingRequests.delete(id);
          reject(new Error('Request timeout'));
        }
      }, 15000);
    });
  }

  startHeartbeat() {
    this.heartbeatTimer = setInterval(() => {
      if (this.connected) {
        this.sendRequest('ping').catch(() => {});
      }
    }, 30000);
  }

  scheduleReconnect() {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.connected && this.server) {
        this.connect(this.server, this.login, this.password).catch(() => {});
      }
    }, 5000);
  }

  disconnect() {
    clearInterval(this.heartbeatTimer);
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
    }
    this.connected = false;
    this.authenticated = false;
  }

  getAccountInfo() {
    return this.account;
  }
}

module.exports = MT5Connection;
