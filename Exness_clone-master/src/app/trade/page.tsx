'use client'
import React, { useEffect, useRef, useState, useCallback } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import logo from '@/app/utils/logo.svg'

const WS_URL = process.env.NEXT_PUBLIC_WS_URL
  || (typeof window !== 'undefined' && window.location.hostname !== 'localhost'
    ? `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws`
    : 'ws://localhost:4000/ws')
const API_URL = process.env.NEXT_PUBLIC_API_URL
  || (typeof window !== 'undefined' && window.location.hostname !== 'localhost'
    ? window.location.origin
    : 'http://localhost:4000')

type Tick = { symbol: string; bid: number; ask: number; spread: number; digits: number; time: number }
type Position = { id: number; symbol: string; type: string; volume: number; openPrice: number; currentPrice: number; sl: number; tp: number; profit: number; swap: number; commission: number; openTime: number }
type Order = { id: number; symbol: string; type: string; volume: number; price: number; sl: number; tp: number; openTime: number }
type Account = { login: string; balance: number; equity: number; margin: number; freeMargin: number; profit: number; leverage: number; currency: string }
type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number }

export default function TradePage() {
  const ws = useRef<WebSocket | null>(null)
  const chartRef = useRef<HTMLCanvasElement>(null)
  const [connected, setConnected] = useState(false)
  const [authenticated, setAuthenticated] = useState(false)
  const [account, setAccount] = useState<Account | null>(null)
  const [positions, setPositions] = useState<Position[]>([])
  const [orders, setOrders] = useState<Order[]>([])
  const [history, setHistory] = useState<any[]>([])
  const [ticks, setTicks] = useState<Map<string, Tick>>(new Map())
  const [candles, setCandles] = useState<Candle[]>([])
  const [symbols, setSymbols] = useState<any[]>([])
  const [selectedSymbol, setSelectedSymbol] = useState('EURUSD')
  const [timeframe, setTimeframe] = useState('M1')
  const [activeTab, setActiveTab] = useState('positions')
  const [authMode, setAuthMode] = useState<'login'|'register'>('login')
  const [loginForm, setLoginForm] = useState({ login: '', email: '', password: '', server: '', broker: '' })
  const [registerForm, setRegisterForm] = useState({ name: '', email: '', password: '', confirm: '', phone: '', country: '' })
  const [authError, setAuthError] = useState('')
  const [authToken, setAuthToken] = useState('')
  const [userName, setUserName] = useState('')
  const [orderForm, setOrderForm] = useState({ volume: '0.01', sl: '', tp: '' })
  const [pendingForm, setPendingForm] = useState({ orderType: 'buy_limit', volume: '0.01', price: '', sl: '', tp: '' })
  const [logs, setLogs] = useState<string[]>([])
  const [brokers, setBrokers] = useState<any[]>([])
  const [showDeposit, setShowDeposit] = useState(false)
  const [depositAmount, setDepositAmount] = useState('')
  const [chartTab, setChartTab] = useState('chart')

  const addLog = useCallback((msg: string) => {
    setLogs(prev => [...prev.slice(-100), `[${new Date().toLocaleTimeString()}] ${msg}`])
  }, [])

  // WebSocket connection
  useEffect(() => {
    const connect = () => {
      const socket = new WebSocket(WS_URL)
      ws.current = socket

      socket.onopen = () => {
        setConnected(true)
        addLog('Connected to MT5 server')
        socket.send(JSON.stringify({ type: 'symbols' }))
        socket.send(JSON.stringify({ type: 'brokers' }))
      }

      socket.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data)
          handleMessage(msg)
        } catch {}
      }

      socket.onclose = () => {
        setConnected(false)
        addLog('Disconnected')
        setTimeout(connect, 3000)
      }

      socket.onerror = () => {
        addLog('Connection error')
      }
    }

    connect()
    return () => { ws.current?.close() }
  }, [])

  const send = (data: any) => {
    if (ws.current?.readyState === WebSocket.OPEN) {
      ws.current.send(JSON.stringify(data))
    }
  }

  const handleMessage = (msg: any) => {
    switch (msg.type) {
      case 'login_success':
        setAuthenticated(true)
        setAccount(msg.account)
        if (msg.name) setUserName(msg.name)
        if (msg.token) {
          setAuthToken(msg.token)
          localStorage.setItem('mt5_token', msg.token)
        }
        addLog(`Logged in: Account ${msg.account.login}`)
        send({ type: 'positions' })
        send({ type: 'orders' })
        send({ type: 'history' })
        send({ type: 'market_watch' })
        break
      case 'login_error':
        setAuthError(msg.message || 'Login failed')
        addLog(`Login failed: ${msg.message}`)
        // Clear saved token if it was invalid
        if (authToken) {
          localStorage.removeItem('mt5_token')
          setAuthToken('')
        }
        break
      case 'symbols':
        setSymbols(msg.symbols)
        break
      case 'brokers':
        setBrokers(msg.brokers)
        break
      case 'tick':
        setTicks(prev => new Map(prev).set(msg.symbol, msg))
        break
      case 'candles':
        setCandles(msg.candles)
        break
      case 'market_watch':
        const newTicks = new Map<string, Tick>()
        for (const [sym, price] of Object.entries(msg.prices) as any) {
          newTicks.set(sym, price)
        }
        setTicks(newTicks)
        break
      case 'positions':
        setPositions(msg.positions)
        break
      case 'orders':
        setOrders(msg.orders)
        break
      case 'history':
        setHistory(msg.history)
        break
      case 'position_update':
        setPositions(prev => prev.map(p => p.id === msg.position.id ? msg.position : p))
        break
      case 'position_opened':
        setPositions(prev => [...prev, msg.position])
        addLog(`Position opened: ${msg.position.type.toUpperCase()} ${msg.position.volume} ${msg.position.symbol} @ ${msg.position.openPrice}`)
        break
      case 'position_closed':
        setPositions(prev => prev.filter(p => p.id !== msg.trade.id))
        setHistory(prev => [...prev, msg.trade])
        addLog(`Position closed: ${msg.trade.symbol} P&L: ${msg.trade.profit}`)
        break
      case 'order_placed':
        setOrders(prev => [...prev, msg.order])
        addLog(`Order placed: ${msg.order.type} ${msg.order.symbol}`)
        break
      case 'order_cancelled':
        setOrders(prev => prev.filter(o => o.id !== msg.order.id))
        break
      case 'account_update':
      case 'balance_update':
        setAccount(msg.account)
        break
      case 'trade_success':
        send({ type: 'positions' })
        send({ type: 'account_info' })
        break
      case 'trade_error':
        addLog(`Trade error: ${msg.message}`)
        break
      case 'deposit_success':
      case 'withdraw_success':
        setAccount(msg.account)
        setShowDeposit(false)
        addLog(msg.type === 'deposit_success' ? 'Deposit successful' : 'Withdrawal successful')
        break
      case 'subscribed':
        send({ type: 'candles', symbol: msg.symbol, timeframe, count: 100 })
        break
      case 'error':
        addLog(`Error: ${msg.message}`)
        break
    }
  }

  // Subscribe to selected symbol
  useEffect(() => {
    if (connected && selectedSymbol) {
      send({ type: 'subscribe', symbol: selectedSymbol })
      send({ type: 'candles', symbol: selectedSymbol, timeframe, count: 100 })
    }
  }, [connected, selectedSymbol, timeframe])

  // Draw chart
  useEffect(() => {
    if (!chartRef.current || candles.length === 0) return
    const canvas = chartRef.current
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = window.devicePixelRatio || 1
    const rect = canvas.getBoundingClientRect()
    canvas.width = rect.width * dpr
    canvas.height = rect.height * dpr
    ctx.scale(dpr, dpr)
    const W = rect.width
    const H = rect.height

    // Dark background
    ctx.fillStyle = '#161a22'
    ctx.fillRect(0, 0, W, H)

    const visible = candles.slice(-60)
    if (visible.length === 0) return

    const high = Math.max(...visible.map(c => c.high))
    const low = Math.min(...visible.map(c => c.low))
    const range = high - low || 1
    const padding = 50
    const candleW = (W - padding * 2) / visible.length
    const bodyW = candleW * 0.6

    const toY = (price: number) => padding + ((high - price) / range) * (H - padding * 2)

    // Grid
    ctx.strokeStyle = '#1e2430'
    ctx.lineWidth = 0.5
    for (let i = 0; i < 5; i++) {
      const y = padding + (i / 4) * (H - padding * 2)
      ctx.beginPath()
      ctx.moveTo(padding, y)
      ctx.lineTo(W - 10, y)
      ctx.stroke()

      const price = high - (i / 4) * range
      ctx.fillStyle = '#8899aa'
      ctx.font = '10px monospace'
      ctx.fillText(price.toFixed(visible[0]?.close > 100 ? 2 : 5), W - 48, y + 3)
    }

    // Candles
    visible.forEach((c, i) => {
      const x = padding + i * candleW + candleW / 2
      const isGreen = c.close >= c.open
      const color = isGreen ? '#26a69a' : '#ef5350'

      // Wick
      ctx.strokeStyle = color
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(x, toY(c.high))
      ctx.lineTo(x, toY(c.low))
      ctx.stroke()

      // Body
      const openY = toY(c.open)
      const closeY = toY(c.close)
      ctx.fillStyle = color
      ctx.fillRect(x - bodyW / 2, Math.min(openY, closeY), bodyW, Math.max(Math.abs(closeY - openY), 1))
    })

    // Current price line
    const currentTick = ticks.get(selectedSymbol)
    if (currentTick) {
      const y = toY(currentTick.bid)
      ctx.strokeStyle = '#ffd54f'
      ctx.setLineDash([4, 4])
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(padding, y)
      ctx.lineTo(W - 50, y)
      ctx.stroke()
      ctx.setLineDash([])

      ctx.fillStyle = '#ffd54f'
      ctx.fillRect(W - 50, y - 8, 50, 16)
      ctx.fillStyle = '#000'
      ctx.font = 'bold 10px monospace'
      ctx.fillText(currentTick.bid.toFixed(currentTick.digits), W - 48, y + 3)
    }

  }, [candles, ticks, selectedSymbol])

  // Check for saved token on mount
  useEffect(() => {
    const saved = localStorage.getItem('mt5_token')
    const savedName = localStorage.getItem('mt5_name')
    if (saved) {
      setAuthToken(saved)
      if (savedName) setUserName(savedName)
    }
  }, [])

  // Auto-login with saved token when WS connects
  useEffect(() => {
    if (connected && authToken && !authenticated) {
      send({ type: 'login', token: authToken })
    }
  }, [connected, authToken, authenticated])

  const handleLogin = async () => {
    setAuthError('')
    try {
      const res = await fetch(`${API_URL}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          login: loginForm.login || undefined,
          email: loginForm.email || undefined,
          password: loginForm.password,
        })
      })
      const data = await res.json()
      if (data.error) {
        setAuthError(data.error)
        return
      }
      // Save token and login via WebSocket
      localStorage.setItem('mt5_token', data.token)
      localStorage.setItem('mt5_name', data.name)
      localStorage.setItem('mt5_login', data.login)
      setAuthToken(data.token)
      setUserName(data.name)
      send({ type: 'login', token: data.token })
    } catch (e) {
      setAuthError('Server connection failed')
    }
  }

  const handleRegister = async () => {
    setAuthError('')
    if (registerForm.password !== registerForm.confirm) {
      setAuthError('Passwords do not match')
      return
    }
    if (registerForm.password.length < 6) {
      setAuthError('Password must be at least 6 characters')
      return
    }
    try {
      const res = await fetch(`${API_URL}/api/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: registerForm.name,
          email: registerForm.email,
          password: registerForm.password,
          phone: registerForm.phone,
          country: registerForm.country,
        })
      })
      const data = await res.json()
      if (data.error) {
        setAuthError(data.error)
        return
      }
      // Auto-login after registration
      localStorage.setItem('mt5_token', data.token)
      localStorage.setItem('mt5_name', data.name)
      localStorage.setItem('mt5_login', data.login)
      setAuthToken(data.token)
      setUserName(data.name)
      send({ type: 'login', token: data.token })
    } catch (e) {
      setAuthError('Server connection failed')
    }
  }

  const handleLogout = () => {
    send({ type: 'logout' })
    setAuthenticated(false)
    setAccount(null)
    setPositions([])
    setOrders([])
    setHistory([])
    localStorage.removeItem('mt5_token')
    localStorage.removeItem('mt5_name')
    localStorage.removeItem('mt5_login')
    setAuthToken('')
    setUserName('')
  }

  const handleBuy = () => {
    send({ ...orderForm, type: 'open_position', symbol: selectedSymbol, action: 'buy' })
  }

  const handleSell = () => {
    send({ ...orderForm, type: 'open_position', symbol: selectedSymbol, action: 'sell' })
  }

  const handleClosePosition = (id: number) => {
    send({ type: 'close_position', id })
  }

  const handlePlaceOrder = () => {
    send({ ...pendingForm, type: 'place_order', symbol: selectedSymbol })
  }

  const handleCancelOrder = (id: number) => {
    send({ type: 'cancel_order', id })
  }

  const currentTick = ticks.get(selectedSymbol)
  const totalProfit = positions.reduce((sum, p) => sum + p.profit, 0)

  return (
    <div className="min-h-screen bg-[#0d1117] text-gray-200">
      {/* Top bar */}
      <div className="h-14 bg-[#161a22] border-b border-gray-800 flex items-center justify-between px-4">
        <div className="flex items-center gap-4">
          <Link href="/"><Image src={logo} alt="logo" width={120} className="brightness-200" /></Link>
          <span className="text-sm text-gray-500">|</span>
          <span className="text-sm font-semibold text-yellow-400">Trading Terminal</span>
        </div>
        <div className="flex items-center gap-3">
          <span className={`w-2 h-2 rounded-full ${connected ? 'bg-green-500' : 'bg-red-500'}`}></span>
          <span className="text-xs text-gray-400">{connected ? 'Connected' : 'Disconnected'}</span>
          {authenticated && account && (
            <div className="flex items-center gap-4 ml-4 text-xs">
              {userName && <span className="text-gray-300">{userName}</span>}
              <span className="text-gray-600">#{account.login}</span>
              <span>Balance: <b className="text-white">${account.balance.toFixed(2)}</b></span>
              <span>Equity: <b className="text-white">${account.equity.toFixed(2)}</b></span>
              <span>Free: <b className="text-white">${account.freeMargin.toFixed(2)}</b></span>
              <span className={`${totalProfit >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                P&L: <b>${totalProfit.toFixed(2)}</b>
              </span>
              <button onClick={handleLogout} className="text-gray-500 hover:text-red-400 ml-2">Logout</button>
            </div>
          )}
        </div>
      </div>

      {!authenticated ? (
        /* ── Login / Register Screen ── */
        <div className="flex items-center justify-center h-[calc(100vh-56px)]">
          <div className="bg-[#161a22] rounded-lg p-8 w-[420px] border border-gray-800">
            {/* Tab toggle */}
            <div className="flex mb-6 border-b border-gray-700">
              <button onClick={() => { setAuthMode('login'); setAuthError('') }}
                className={`flex-1 pb-3 text-sm font-bold ${authMode === 'login' ? 'text-yellow-400 border-b-2 border-yellow-400' : 'text-gray-500'}`}>
                Sign In
              </button>
              <button onClick={() => { setAuthMode('register'); setAuthError('') }}
                className={`flex-1 pb-3 text-sm font-bold ${authMode === 'register' ? 'text-yellow-400 border-b-2 border-yellow-400' : 'text-gray-500'}`}>
                Create Account
              </button>
            </div>

            {authError && (
              <div className="bg-red-900/40 border border-red-700 rounded px-3 py-2 mb-4 text-sm text-red-300">{authError}</div>
            )}

            {authMode === 'login' ? (
              /* ── Login Form ── */
              <div className="space-y-4">
                <div>
                  <label className="text-xs text-gray-400 mb-1 block">Account ID or Email</label>
                  <input type="text" className="w-full bg-[#0d1117] border border-gray-700 rounded px-3 py-2 text-sm"
                    value={loginForm.login}
                    onChange={e => {
                      const val = e.target.value
                      if (val.includes('@')) {
                        setLoginForm({ ...loginForm, login: '', email: val })
                      } else {
                        setLoginForm({ ...loginForm, login: val, email: '' })
                      }
                    }}
                    placeholder="e.g. 100001 or you@email.com" />
                </div>

                <div>
                  <label className="text-xs text-gray-400 mb-1 block">Password</label>
                  <input type="password" className="w-full bg-[#0d1117] border border-gray-700 rounded px-3 py-2 text-sm"
                    value={loginForm.password}
                    onChange={e => setLoginForm({ ...loginForm, password: e.target.value })}
                    onKeyDown={e => e.key === 'Enter' && handleLogin()}
                    placeholder="Password" />
                </div>

                <button onClick={handleLogin}
                  className="w-full bg-yellow-400 hover:bg-yellow-300 text-black font-bold py-3 rounded transition">
                  Sign In
                </button>

                <p className="text-center text-xs text-gray-500 mt-3">
                  Don&apos;t have an account?{' '}
                  <button onClick={() => setAuthMode('register')} className="text-yellow-400 hover:underline">Create one</button>
                </p>
              </div>
            ) : (
              /* ── Register Form ── */
              <div className="space-y-3">
                <div>
                  <label className="text-xs text-gray-400 mb-1 block">Full Name</label>
                  <input type="text" className="w-full bg-[#0d1117] border border-gray-700 rounded px-3 py-2 text-sm"
                    value={registerForm.name}
                    onChange={e => setRegisterForm({ ...registerForm, name: e.target.value })}
                    placeholder="John Doe" />
                </div>

                <div>
                  <label className="text-xs text-gray-400 mb-1 block">Email</label>
                  <input type="email" className="w-full bg-[#0d1117] border border-gray-700 rounded px-3 py-2 text-sm"
                    value={registerForm.email}
                    onChange={e => setRegisterForm({ ...registerForm, email: e.target.value })}
                    placeholder="you@email.com" />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-gray-400 mb-1 block">Phone (optional)</label>
                    <input type="tel" className="w-full bg-[#0d1117] border border-gray-700 rounded px-3 py-2 text-sm"
                      value={registerForm.phone}
                      onChange={e => setRegisterForm({ ...registerForm, phone: e.target.value })}
                      placeholder="+254..." />
                  </div>
                  <div>
                    <label className="text-xs text-gray-400 mb-1 block">Country (optional)</label>
                    <input type="text" className="w-full bg-[#0d1117] border border-gray-700 rounded px-3 py-2 text-sm"
                      value={registerForm.country}
                      onChange={e => setRegisterForm({ ...registerForm, country: e.target.value })}
                      placeholder="Kenya" />
                  </div>
                </div>

                <div>
                  <label className="text-xs text-gray-400 mb-1 block">Password</label>
                  <input type="password" className="w-full bg-[#0d1117] border border-gray-700 rounded px-3 py-2 text-sm"
                    value={registerForm.password}
                    onChange={e => setRegisterForm({ ...registerForm, password: e.target.value })}
                    placeholder="Min 6 characters" />
                </div>

                <div>
                  <label className="text-xs text-gray-400 mb-1 block">Confirm Password</label>
                  <input type="password" className="w-full bg-[#0d1117] border border-gray-700 rounded px-3 py-2 text-sm"
                    value={registerForm.confirm}
                    onChange={e => setRegisterForm({ ...registerForm, confirm: e.target.value })}
                    onKeyDown={e => e.key === 'Enter' && handleRegister()}
                    placeholder="Repeat password" />
                </div>

                <button onClick={handleRegister}
                  className="w-full bg-yellow-400 hover:bg-yellow-300 text-black font-bold py-3 rounded transition">
                  Create Account
                </button>

                <p className="text-center text-xs text-gray-500 mt-3">
                  Already have an account?{' '}
                  <button onClick={() => setAuthMode('login')} className="text-yellow-400 hover:underline">Sign in</button>
                </p>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* ── Trading Interface ── */
        <div className="flex h-[calc(100vh-56px)]">
          {/* Left sidebar - Market Watch */}
          <div className="w-56 bg-[#161a22] border-r border-gray-800 overflow-y-auto">
            <div className="p-2 text-xs font-bold text-gray-400 border-b border-gray-800">MARKET WATCH</div>
            {Array.from(ticks.entries()).map(([sym, tick]) => (
              <div key={sym} onClick={() => setSelectedSymbol(sym)}
                className={`px-2 py-1.5 cursor-pointer text-xs flex justify-between hover:bg-gray-800
                  ${sym === selectedSymbol ? 'bg-gray-800 border-l-2 border-yellow-400' : ''}`}>
                <span className="font-medium">{sym}</span>
                <div className="text-right">
                  <span className="text-blue-400">{tick.bid.toFixed(tick.digits)}</span>
                  <span className="text-gray-600 mx-0.5">/</span>
                  <span className="text-red-400">{tick.ask.toFixed(tick.digits)}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Center - Chart + Tables */}
          <div className="flex-1 flex flex-col">
            {/* Symbol bar */}
            <div className="h-10 bg-[#161a22] border-b border-gray-800 flex items-center px-3 gap-3">
              <select value={selectedSymbol} onChange={e => setSelectedSymbol(e.target.value)}
                className="bg-[#0d1117] border border-gray-700 rounded px-2 py-1 text-sm">
                {symbols.map((s: any) => <option key={s.symbol} value={s.symbol}>{s.symbol}</option>)}
              </select>
              {['M1','M5','M15','M30','H1'].map(tf => (
                <button key={tf} onClick={() => setTimeframe(tf)}
                  className={`px-2 py-0.5 text-xs rounded ${tf === timeframe ? 'bg-yellow-400 text-black' : 'text-gray-400 hover:text-white'}`}>
                  {tf}
                </button>
              ))}
              {currentTick && (
                <div className="ml-auto flex gap-4 text-xs">
                  <span>Bid: <b className="text-blue-400">{currentTick.bid.toFixed(currentTick.digits)}</b></span>
                  <span>Ask: <b className="text-red-400">{currentTick.ask.toFixed(currentTick.digits)}</b></span>
                  <span>Spread: <b>{(currentTick.ask - currentTick.bid).toFixed(currentTick.digits)}</b></span>
                </div>
              )}
            </div>

            {/* Chart */}
            <div className="flex-1 relative">
              <canvas ref={chartRef} className="w-full h-full" />
            </div>

            {/* Bottom tabs */}
            <div className="h-[200px] bg-[#161a22] border-t border-gray-800">
              <div className="flex border-b border-gray-800">
                {['positions','orders','history','log'].map(tab => (
                  <button key={tab} onClick={() => setActiveTab(tab)}
                    className={`px-4 py-2 text-xs font-medium capitalize
                      ${activeTab === tab ? 'text-yellow-400 border-b-2 border-yellow-400' : 'text-gray-500 hover:text-gray-300'}`}>
                    {tab} {tab === 'positions' && positions.length > 0 ? `(${positions.length})` : ''}
                    {tab === 'orders' && orders.length > 0 ? `(${orders.length})` : ''}
                  </button>
                ))}
              </div>

              <div className="overflow-auto h-[calc(100%-32px)] text-xs">
                {activeTab === 'positions' && (
                  <table className="w-full">
                    <thead><tr className="text-gray-500 text-left">
                      <th className="px-2 py-1">ID</th><th>Symbol</th><th>Type</th><th>Volume</th>
                      <th>Open Price</th><th>Current</th><th>SL</th><th>TP</th><th>Profit</th><th></th>
                    </tr></thead>
                    <tbody>
                      {positions.map(p => (
                        <tr key={p.id} className="border-t border-gray-800 hover:bg-gray-800/50">
                          <td className="px-2 py-1">{p.id}</td>
                          <td>{p.symbol}</td>
                          <td className={p.type === 'buy' ? 'text-blue-400' : 'text-red-400'}>{p.type.toUpperCase()}</td>
                          <td>{p.volume}</td>
                          <td>{p.openPrice}</td>
                          <td>{p.currentPrice}</td>
                          <td>{p.sl || '-'}</td>
                          <td>{p.tp || '-'}</td>
                          <td className={p.profit >= 0 ? 'text-green-400' : 'text-red-400'}>{p.profit.toFixed(2)}</td>
                          <td><button onClick={() => handleClosePosition(p.id)}
                            className="text-red-400 hover:text-red-300 px-1">Close</button></td>
                        </tr>
                      ))}
                      {positions.length === 0 && <tr><td colSpan={10} className="px-2 py-4 text-center text-gray-500">No open positions</td></tr>}
                    </tbody>
                  </table>
                )}

                {activeTab === 'orders' && (
                  <table className="w-full">
                    <thead><tr className="text-gray-500 text-left">
                      <th className="px-2 py-1">ID</th><th>Symbol</th><th>Type</th><th>Volume</th>
                      <th>Price</th><th>SL</th><th>TP</th><th></th>
                    </tr></thead>
                    <tbody>
                      {orders.map(o => (
                        <tr key={o.id} className="border-t border-gray-800 hover:bg-gray-800/50">
                          <td className="px-2 py-1">{o.id}</td>
                          <td>{o.symbol}</td>
                          <td>{o.type}</td>
                          <td>{o.volume}</td>
                          <td>{o.price}</td>
                          <td>{o.sl || '-'}</td>
                          <td>{o.tp || '-'}</td>
                          <td><button onClick={() => handleCancelOrder(o.id)}
                            className="text-red-400 hover:text-red-300 px-1">Cancel</button></td>
                        </tr>
                      ))}
                      {orders.length === 0 && <tr><td colSpan={8} className="px-2 py-4 text-center text-gray-500">No pending orders</td></tr>}
                    </tbody>
                  </table>
                )}

                {activeTab === 'history' && (
                  <table className="w-full">
                    <thead><tr className="text-gray-500 text-left">
                      <th className="px-2 py-1">ID</th><th>Symbol</th><th>Type</th><th>Volume</th>
                      <th>Open</th><th>Close</th><th>Profit</th>
                    </tr></thead>
                    <tbody>
                      {history.filter(h => h.closePrice).map((h, i) => (
                        <tr key={i} className="border-t border-gray-800">
                          <td className="px-2 py-1">{h.id}</td>
                          <td>{h.symbol}</td>
                          <td className={h.type === 'buy' ? 'text-blue-400' : 'text-red-400'}>{h.type?.toUpperCase()}</td>
                          <td>{h.volume}</td>
                          <td>{h.openPrice}</td>
                          <td>{h.closePrice}</td>
                          <td className={h.profit >= 0 ? 'text-green-400' : 'text-red-400'}>{h.profit?.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {activeTab === 'log' && (
                  <div className="p-2 font-mono text-[11px] text-gray-400 space-y-0.5">
                    {logs.map((l, i) => <div key={i}>{l}</div>)}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right sidebar - Order panel */}
          <div className="w-60 bg-[#161a22] border-l border-gray-800 p-3 space-y-4 overflow-y-auto">
            <div className="text-xs font-bold text-gray-400">MARKET ORDER</div>
            <div className="space-y-2">
              <div>
                <label className="text-[10px] text-gray-500">Volume (lots)</label>
                <input type="text" value={orderForm.volume} onChange={e => setOrderForm({...orderForm, volume: e.target.value})}
                  className="w-full bg-[#0d1117] border border-gray-700 rounded px-2 py-1.5 text-sm" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-gray-500">Stop Loss</label>
                  <input type="text" value={orderForm.sl} onChange={e => setOrderForm({...orderForm, sl: e.target.value})}
                    className="w-full bg-[#0d1117] border border-gray-700 rounded px-2 py-1.5 text-sm" placeholder="0" />
                </div>
                <div>
                  <label className="text-[10px] text-gray-500">Take Profit</label>
                  <input type="text" value={orderForm.tp} onChange={e => setOrderForm({...orderForm, tp: e.target.value})}
                    className="w-full bg-[#0d1117] border border-gray-700 rounded px-2 py-1.5 text-sm" placeholder="0" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={handleBuy}
                  className="bg-blue-600 hover:bg-blue-500 text-white py-2 rounded text-sm font-bold transition">
                  BUY<br/><span className="text-[10px]">{currentTick?.ask.toFixed(currentTick?.digits)}</span>
                </button>
                <button onClick={handleSell}
                  className="bg-red-600 hover:bg-red-500 text-white py-2 rounded text-sm font-bold transition">
                  SELL<br/><span className="text-[10px]">{currentTick?.bid.toFixed(currentTick?.digits)}</span>
                </button>
              </div>
            </div>

            <div className="border-t border-gray-800 pt-3">
              <div className="text-xs font-bold text-gray-400 mb-2">PENDING ORDER</div>
              <div className="space-y-2">
                <select value={pendingForm.orderType} onChange={e => setPendingForm({...pendingForm, orderType: e.target.value})}
                  className="w-full bg-[#0d1117] border border-gray-700 rounded px-2 py-1.5 text-sm">
                  <option value="buy_limit">Buy Limit</option>
                  <option value="sell_limit">Sell Limit</option>
                  <option value="buy_stop">Buy Stop</option>
                  <option value="sell_stop">Sell Stop</option>
                </select>
                <input type="text" value={pendingForm.price} onChange={e => setPendingForm({...pendingForm, price: e.target.value})}
                  className="w-full bg-[#0d1117] border border-gray-700 rounded px-2 py-1.5 text-sm" placeholder="Price" />
                <input type="text" value={pendingForm.volume} onChange={e => setPendingForm({...pendingForm, volume: e.target.value})}
                  className="w-full bg-[#0d1117] border border-gray-700 rounded px-2 py-1.5 text-sm" placeholder="Volume" />
                <button onClick={handlePlaceOrder}
                  className="w-full bg-gray-700 hover:bg-gray-600 text-white py-2 rounded text-sm font-medium transition">
                  Place Order
                </button>
              </div>
            </div>

            <div className="border-t border-gray-800 pt-3">
              <div className="text-xs font-bold text-gray-400 mb-2">ACCOUNT</div>
              {account && (
                <div className="space-y-1 text-xs">
                  <div className="flex justify-between"><span className="text-gray-500">Account</span><span>{account.login}</span></div>
                  <div className="flex justify-between"><span className="text-gray-500">Balance</span><span>${account.balance.toFixed(2)}</span></div>
                  <div className="flex justify-between"><span className="text-gray-500">Equity</span><span>${account.equity.toFixed(2)}</span></div>
                  <div className="flex justify-between"><span className="text-gray-500">Margin</span><span>${account.margin.toFixed(2)}</span></div>
                  <div className="flex justify-between"><span className="text-gray-500">Free Margin</span><span>${account.freeMargin.toFixed(2)}</span></div>
                  <div className="flex justify-between"><span className="text-gray-500">Leverage</span><span>1:{account.leverage}</span></div>
                  <div className="grid grid-cols-2 gap-2 mt-2">
                    <button onClick={() => setShowDeposit(true)}
                      className="bg-green-700 hover:bg-green-600 text-white py-1.5 rounded text-xs transition">Deposit</button>
                    <button onClick={() => { setShowDeposit(true) }}
                      className="bg-orange-700 hover:bg-orange-600 text-white py-1.5 rounded text-xs transition">Withdraw</button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Deposit/Withdraw modal */}
      {showDeposit && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
          <div className="bg-[#161a22] rounded-lg p-6 w-80 border border-gray-700">
            <h3 className="text-lg font-bold mb-4">Deposit / Withdraw</h3>
            <input type="number" value={depositAmount} onChange={e => setDepositAmount(e.target.value)}
              className="w-full bg-[#0d1117] border border-gray-700 rounded px-3 py-2 mb-3 text-sm" placeholder="Amount (USD)" />
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => { send({ type: 'deposit', amount: depositAmount }); setDepositAmount('') }}
                className="bg-green-600 hover:bg-green-500 text-white py-2 rounded text-sm font-bold">Deposit</button>
              <button onClick={() => { send({ type: 'withdraw', amount: depositAmount }); setDepositAmount('') }}
                className="bg-orange-600 hover:bg-orange-500 text-white py-2 rounded text-sm font-bold">Withdraw</button>
            </div>
            <button onClick={() => setShowDeposit(false)}
              className="w-full mt-2 text-gray-400 hover:text-white text-sm py-1">Cancel</button>
          </div>
        </div>
      )}
    </div>
  )
}
