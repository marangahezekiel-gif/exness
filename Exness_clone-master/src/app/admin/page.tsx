'use client'
import React, { useEffect, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import logo from '@/app/utils/logo.svg'

const API_URL = process.env.NEXT_PUBLIC_API_URL
  || (typeof window !== 'undefined' && window.location.hostname !== 'localhost'
    ? window.location.origin
    : 'http://localhost:4000')

type User = {
  login: string; name: string; email: string; role: string;
  phone: string; country: string; leverage: number;
  createdAt: number; lastLogin: number | null;
}

type AccountDetail = {
  user: User;
  account: { login: string; balance: number; equity: number; margin: number; freeMargin: number; profit: number; leverage: number };
  positions: any[];
  history: any[];
}

export default function AdminPage() {
  const [token, setToken] = useState('')
  const [isAdmin, setIsAdmin] = useState(false)
  const [users, setUsers] = useState<User[]>([])
  const [selected, setSelected] = useState<AccountDetail | null>(null)
  const [depositAmt, setDepositAmt] = useState('')
  const [withdrawAmt, setWithdrawAmt] = useState('')
  const [msg, setMsg] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const saved = localStorage.getItem('mt5_token')
    if (saved) {
      setToken(saved)
      checkAdmin(saved)
    } else {
      setLoading(false)
    }
  }, [])

  const checkAdmin = async (t: string) => {
    try {
      const res = await fetch(`${API_URL}/api/me`, { headers: { Authorization: `Bearer ${t}` } })
      const data = await res.json()
      if (data.role === 'admin') {
        setIsAdmin(true)
        loadUsers(t)
      }
    } catch {}
    setLoading(false)
  }

  const loadUsers = async (t?: string) => {
    const authToken = t || token
    try {
      const res = await fetch(`${API_URL}/api/admin/users`, { headers: { Authorization: `Bearer ${authToken}` } })
      const data = await res.json()
      if (data.users) setUsers(data.users)
    } catch {}
  }

  const selectUser = async (login: string) => {
    try {
      const res = await fetch(`${API_URL}/api/admin/users/${login}`, { headers: { Authorization: `Bearer ${token}` } })
      const data = await res.json()
      setSelected(data)
      setMsg('')
    } catch {}
  }

  const doDeposit = async () => {
    if (!selected || !depositAmt) return
    const res = await fetch(`${API_URL}/api/admin/users/${selected.user.login}/deposit`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: depositAmt })
    })
    const data = await res.json()
    if (data.success) { setMsg(`Deposited $${depositAmt}`); setDepositAmt(''); selectUser(selected.user.login) }
    else setMsg(data.error)
  }

  const doWithdraw = async () => {
    if (!selected || !withdrawAmt) return
    const res = await fetch(`${API_URL}/api/admin/users/${selected.user.login}/withdraw`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: withdrawAmt })
    })
    const data = await res.json()
    if (data.success) { setMsg(`Withdrew $${withdrawAmt}`); setWithdrawAmt(''); selectUser(selected.user.login) }
    else setMsg(data.error)
  }

  const deleteUser = async (login: string) => {
    if (!confirm(`Delete account ${login}?`)) return
    const res = await fetch(`${API_URL}/api/admin/users/${login}`, {
      method: 'DELETE', headers: { Authorization: `Bearer ${token}` }
    })
    const data = await res.json()
    if (data.success) { setSelected(null); loadUsers() }
    else setMsg(data.error)
  }

  const toggleRole = async (login: string, currentRole: string) => {
    const newRole = currentRole === 'admin' ? 'user' : 'admin'
    await fetch(`${API_URL}/api/admin/users/${login}/role`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: newRole })
    })
    loadUsers()
    if (selected?.user.login === login) selectUser(login)
  }

  if (loading) return <div className="min-h-screen bg-[#0d1117] flex items-center justify-center text-gray-400">Loading...</div>

  if (!isAdmin) {
    return (
      <div className="min-h-screen bg-[#0d1117] flex items-center justify-center">
        <div className="bg-[#161a22] rounded-lg p-8 w-96 border border-gray-800 text-center">
          <h2 className="text-xl font-bold text-white mb-4">Admin Access Only</h2>
          <p className="text-gray-400 text-sm mb-6">Log in to the trading terminal with your admin account first, then come back here.</p>
          <Link href="/trade" className="bg-yellow-400 hover:bg-yellow-300 text-black font-bold py-3 px-6 rounded inline-block">
            Go to Trading Terminal
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#0d1117] text-gray-200">
      {/* Top bar */}
      <div className="h-14 bg-[#161a22] border-b border-gray-800 flex items-center justify-between px-4">
        <div className="flex items-center gap-4">
          <Link href="/"><Image src={logo} alt="logo" width={120} className="brightness-200" /></Link>
          <span className="text-sm text-gray-500">|</span>
          <span className="text-sm font-semibold text-red-400">Admin Panel</span>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span className="text-gray-400">{users.length} users</span>
          <Link href="/trade" className="text-yellow-400 hover:underline">Trading Terminal</Link>
        </div>
      </div>

      <div className="flex h-[calc(100vh-56px)]">
        {/* Users list */}
        <div className="w-80 bg-[#161a22] border-r border-gray-800 overflow-y-auto">
          <div className="p-3 border-b border-gray-800 text-xs font-bold text-gray-400">REGISTERED ACCOUNTS</div>
          {users.map(u => (
            <div key={u.login} onClick={() => selectUser(u.login)}
              className={`px-3 py-2.5 cursor-pointer border-b border-gray-800/50 hover:bg-gray-800/50 ${selected?.user.login === u.login ? 'bg-gray-800 border-l-2 border-yellow-400' : ''}`}>
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">{u.name}</span>
                <span className={`text-[10px] px-1.5 py-0.5 rounded ${u.role === 'admin' ? 'bg-red-900/50 text-red-400' : 'bg-gray-800 text-gray-500'}`}>
                  {u.role}
                </span>
              </div>
              <div className="text-xs text-gray-500 mt-0.5">#{u.login} &middot; {u.email}</div>
              <div className="text-[10px] text-gray-600 mt-0.5">
                Joined {new Date(u.createdAt).toLocaleDateString()}
                {u.lastLogin && ` · Last login ${new Date(u.lastLogin).toLocaleDateString()}`}
              </div>
            </div>
          ))}
        </div>

        {/* Detail panel */}
        <div className="flex-1 p-6 overflow-y-auto">
          {!selected ? (
            <div className="flex items-center justify-center h-full text-gray-600">Select a user to manage</div>
          ) : (
            <div className="max-w-3xl">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h2 className="text-2xl font-bold">{selected.user.name}</h2>
                  <p className="text-gray-400 text-sm">{selected.user.email} &middot; Account #{selected.user.login}</p>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => toggleRole(selected.user.login, selected.user.role)}
                    className={`text-xs px-3 py-1.5 rounded ${selected.user.role === 'admin' ? 'bg-gray-700 text-gray-300' : 'bg-red-900/50 text-red-400'}`}>
                    {selected.user.role === 'admin' ? 'Remove Admin' : 'Make Admin'}
                  </button>
                  {selected.user.role !== 'admin' && (
                    <button onClick={() => deleteUser(selected.user.login)}
                      className="text-xs px-3 py-1.5 rounded bg-red-900/50 text-red-400 hover:bg-red-800/50">
                      Delete Account
                    </button>
                  )}
                </div>
              </div>

              {msg && <div className="bg-green-900/30 border border-green-800 rounded px-3 py-2 mb-4 text-sm text-green-300">{msg}</div>}

              {/* Account info */}
              <div className="grid grid-cols-4 gap-4 mb-6">
                <div className="bg-[#161a22] rounded-lg p-4 border border-gray-800">
                  <div className="text-xs text-gray-500">Balance</div>
                  <div className="text-xl font-bold">${selected.account.balance.toFixed(2)}</div>
                </div>
                <div className="bg-[#161a22] rounded-lg p-4 border border-gray-800">
                  <div className="text-xs text-gray-500">Equity</div>
                  <div className="text-xl font-bold">${selected.account.equity.toFixed(2)}</div>
                </div>
                <div className="bg-[#161a22] rounded-lg p-4 border border-gray-800">
                  <div className="text-xs text-gray-500">Margin</div>
                  <div className="text-xl font-bold">${selected.account.margin.toFixed(2)}</div>
                </div>
                <div className="bg-[#161a22] rounded-lg p-4 border border-gray-800">
                  <div className="text-xs text-gray-500">P&L</div>
                  <div className={`text-xl font-bold ${selected.account.profit >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                    ${selected.account.profit.toFixed(2)}
                  </div>
                </div>
              </div>

              {/* User details */}
              <div className="bg-[#161a22] rounded-lg p-4 border border-gray-800 mb-6">
                <div className="text-xs font-bold text-gray-400 mb-3">USER DETAILS</div>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div><span className="text-gray-500">Phone:</span> {selected.user.phone || 'Not set'}</div>
                  <div><span className="text-gray-500">Country:</span> {selected.user.country || 'Not set'}</div>
                  <div><span className="text-gray-500">Leverage:</span> 1:{selected.user.leverage || selected.account.leverage}</div>
                  <div><span className="text-gray-500">Role:</span> {selected.user.role}</div>
                </div>
              </div>

              {/* Deposit / Withdraw */}
              <div className="bg-[#161a22] rounded-lg p-4 border border-gray-800 mb-6">
                <div className="text-xs font-bold text-gray-400 mb-3">BALANCE MANAGEMENT</div>
                <div className="flex gap-3">
                  <input type="number" value={depositAmt} onChange={e => setDepositAmt(e.target.value)}
                    className="flex-1 bg-[#0d1117] border border-gray-700 rounded px-3 py-2 text-sm" placeholder="Amount (USD)" />
                  <button onClick={doDeposit}
                    className="bg-green-700 hover:bg-green-600 text-white px-4 py-2 rounded text-sm font-medium">Deposit</button>
                  <input type="number" value={withdrawAmt} onChange={e => setWithdrawAmt(e.target.value)}
                    className="flex-1 bg-[#0d1117] border border-gray-700 rounded px-3 py-2 text-sm" placeholder="Amount (USD)" />
                  <button onClick={doWithdraw}
                    className="bg-orange-700 hover:bg-orange-600 text-white px-4 py-2 rounded text-sm font-medium">Withdraw</button>
                </div>
              </div>

              {/* Open positions */}
              <div className="bg-[#161a22] rounded-lg p-4 border border-gray-800 mb-6">
                <div className="text-xs font-bold text-gray-400 mb-3">OPEN POSITIONS ({selected.positions.length})</div>
                {selected.positions.length === 0 ? (
                  <p className="text-gray-600 text-sm">No open positions</p>
                ) : (
                  <table className="w-full text-xs">
                    <thead><tr className="text-gray-500 text-left">
                      <th className="pb-2">ID</th><th>Symbol</th><th>Type</th><th>Volume</th><th>Open</th><th>Current</th><th>P&L</th>
                    </tr></thead>
                    <tbody>
                      {selected.positions.map((p: any) => (
                        <tr key={p.id} className="border-t border-gray-800">
                          <td className="py-1">{p.id}</td>
                          <td>{p.symbol}</td>
                          <td className={p.type === 'buy' ? 'text-blue-400' : 'text-red-400'}>{p.type.toUpperCase()}</td>
                          <td>{p.volume}</td>
                          <td>{p.openPrice}</td>
                          <td>{p.currentPrice}</td>
                          <td className={p.profit >= 0 ? 'text-green-400' : 'text-red-400'}>${p.profit?.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Trade history */}
              <div className="bg-[#161a22] rounded-lg p-4 border border-gray-800">
                <div className="text-xs font-bold text-gray-400 mb-3">TRADE HISTORY (last {selected.history.length})</div>
                {selected.history.length === 0 ? (
                  <p className="text-gray-600 text-sm">No trade history</p>
                ) : (
                  <table className="w-full text-xs">
                    <thead><tr className="text-gray-500 text-left">
                      <th className="pb-2">Type</th><th>Symbol</th><th>Volume</th><th>Open</th><th>Close</th><th>P&L</th><th>Time</th>
                    </tr></thead>
                    <tbody>
                      {selected.history.filter((h: any) => h.closePrice).map((h: any, i: number) => (
                        <tr key={i} className="border-t border-gray-800">
                          <td className="py-1">{h.type?.toUpperCase()}</td>
                          <td>{h.symbol}</td>
                          <td>{h.volume}</td>
                          <td>{h.openPrice}</td>
                          <td>{h.closePrice}</td>
                          <td className={h.profit >= 0 ? 'text-green-400' : 'text-red-400'}>${h.profit?.toFixed(2)}</td>
                          <td className="text-gray-500">{new Date(h.closeTime).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
