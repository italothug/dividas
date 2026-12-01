import MoneyInput from './MoneyInput'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowDownCircle,
  ArrowUpCircle,
  BookOpen,
  ChevronDown,
  Columns2,
  Download,
  Eye,
  EyeOff,
  History,
  List,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  Users,
  Wallet,
  X
} from 'lucide-react'
import { supabase } from './lib/supabase'
import { approveAccount, loadCloudHistory, loadPendingAccounts } from './lib/storage'
import useLedger from './useLedger'
import LegacyNotice from './LegacyNotice'
import { deleteEntries, undoDeletion, editEntries, backupSummary, postponeIncome, undoPostponement } from './lib/operations'
import { cardDetailSummary, financialSummary, parseCurrency, validateLedgerState } from './lib/ledger'
import Debtors from './Debtors'
import CardDetails from './CardDetails'
import { scheduleCard, scheduleExpense, scheduleIncome, ensureMonths, validInstallments } from './lib/planning'

const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const OUT_TYPES = {
  fixa: ['Fixa', 'cat-fixa'],
  investimento: ['Investimento', 'cat-invest'],
  cartao: ['Cartão', 'cat-cartao'],
  divida: ['Dívida', 'cat-divida']
}
const IN_TYPES = {
  salario: ['Salário', 'cat-salario'],
  extra: ['Renda extra', 'cat-extra'],
  devem: ['Devedor', 'cat-devem']
}
const IN_ORDER = { salario: 0, extra: 1, devem: 2 }
const OUT_ORDER = { fixa: 0, investimento: 1, cartao: 2, divida: 3 }
const sortEntries = items => [...items].sort((a, b) => (IN_ORDER[a.tipo] ?? 99) - (IN_ORDER[b.tipo] ?? 99) || b.valor - a.valor)
const sortExpenses = items => [...items].sort((a, b) => (OUT_ORDER[a.tipo] ?? 99) - (OUT_ORDER[b.tipo] ?? 99) || b.valor - a.valor)
const id = () => crypto.randomUUID()
function downloadJson(content, name) {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
const nextMonth = key => {
  const [y, m] = key.split('-').map(Number)
  return monthKey(new Date(y, m, 1))
}
const money = value => Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const monthLabel = key => {
  const [y, m] = key.split('-').map(Number)
  return `${MONTHS[m - 1].slice(0, 3)}/${String(y).slice(2)}`
}
const longLabel = key => {
  const [y, m] = key.split('-').map(Number)
  return `${MONTHS[m - 1]} de ${y}`
}

function useSlidingPill(trackRef, pillRef, activeSelector, deps) {
  useLayoutEffect(() => {
    const track = trackRef.current
    const pill = pillRef.current
    if (!track || !pill) return

    const sync = () => {
      const target = track.querySelector(activeSelector)
      if (!target || target.offsetWidth === 0 || target.offsetHeight === 0) {
        pill.classList.remove('is-ready')
        return
      }
      pill.style.width = `${target.offsetWidth}px`
      pill.style.height = `${target.offsetHeight}px`
      pill.style.transform = `translate3d(${target.offsetLeft}px, ${target.offsetTop}px, 0)`
      pill.classList.add('is-ready')
    }

    sync()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(sync)
    ro.observe(track)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}

export default function App() {
  const controller = useLedger()
  return <LedgerWorkspace key={controller.identityKey} controller={controller} />
}

function LedgerWorkspace({ controller }) {
  const { state, session, accountAccess, status, setStatus, persist, logout, online, conflict, lastSync } = controller
  const [view, setView] = useState('ledger')
  const [layoutMode, setLayoutMode] = useState('split')
  const [hidePaid, setHidePaid] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [newEntryOpen, setNewEntryOpen] = useState(false)
  const [newExpenseOpen, setNewExpenseOpen] = useState(false)
  const [authOpen, setAuthOpen] = useState(false)
  const [recoveryOpen, setRecoveryOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [year, setYear] = useState(null)
  const [income, setIncome] = useState({ desc: '', valor: '', tipo: 'salario', parcelaAtual: 1, parcelaTotal: 1 })
  const [expense, setExpense] = useState({ desc: '', valor: '', tipo: 'fixa', parcelas: 1, detalhes: [] })
  const [history, setHistory] = useState(null)
  const [restore, setRestore] = useState(null)
  const [removing, setRemoving] = useState(null)
  const [undo, setUndo] = useState(null)
  const [editing, setEditing] = useState(null)
  const [installPrompt, setInstallPrompt] = useState(null)
  const [adminOpen, setAdminOpen] = useState(false)
  const [pendingAccounts, setPendingAccounts] = useState([])

  const importRef = useRef(null)
  const moreRef = useRef(null)
  const desktopNavRef = useRef(null)
  const desktopNavPillRef = useRef(null)
  const mobileNavRef = useRef(null)
  const mobileNavPillRef = useRef(null)
  const monthTrackRef = useRef(null)
  const monthPillRef = useRef(null)
  const layoutTrackRef = useRef(null)
  const layoutPillRef = useRef(null)

  useEffect(() => {
    const captureInstall = event => {
      event.preventDefault()
      setInstallPrompt(event)
    }
    window.addEventListener('beforeinstallprompt', captureInstall)
    return () => window.removeEventListener('beforeinstallprompt', captureInstall)
  }, [])

  useEffect(() => {
    if (controller.recovery) setRecoveryOpen(true)
  }, [controller.recovery])

  useEffect(() => {
    if (!moreOpen) return
    const handleOutside = e => {
      if (moreRef.current && !moreRef.current.contains(e.target)) setMoreOpen(false)
    }
    const handleEsc = e => {
      if (e.key === 'Escape') setMoreOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEsc)
    }
  }, [moreOpen])

  const key = state?.mesAtual || monthKey()
  const selectedYear = year ?? Number(key.slice(0, 4))
  const months = state ? state.mesesLista.filter(m => Number(m.slice(0, 4)) === selectedYear) : []

  useSlidingPill(desktopNavRef, desktopNavPillRef, `[data-nav="${view}"]`, [view, !!state, !!accountAccess])
  useSlidingPill(mobileNavRef, mobileNavPillRef, `[data-nav="${view}"]`, [view, !!state, !!accountAccess])
  useSlidingPill(monthTrackRef, monthPillRef, '.month-chip.is-active', [key, months.length, view])
  useSlidingPill(layoutTrackRef, layoutPillRef, `[data-layout="${layoutMode}"]`, [layoutMode, view])

  if (!state) {
    return (
      <main className="loading-screen">
        <div className="loading-card">
          <h1>Caderno de Contas</h1>
          <p>{status || 'Carregando dados...'}</p>
          <div className="approval-actions">
            <button type="button" className="btn-primary tactile" onClick={() => window.location.reload()}>
              Tentar novamente
            </button>
          </div>
        </div>
      </main>
    )
  }

  async function openAdmin() {
    setStatus('Carregando solicitações...')
    try {
      setPendingAccounts(await loadPendingAccounts())
      setAdminOpen(true)
      setStatus('')
    } catch {
      setStatus('Não foi possível carregar as solicitações.')
    }
  }

  async function approve(userId, app) {
    await approveAccount(userId, app)
    setPendingAccounts(items => items.filter(item => item.user_id !== userId || item.app !== app))
    setStatus(`Acesso ao ${app === 'comanda' ? 'Comanda' : 'Dividas'} aprovado.`)
  }

  if (session && !accountAccess) {
    return (
      <main className="loading-screen">
        <div className="loading-card">
          <h1>Caderno de Contas</h1>
          <p>Verificando autorização da conta...</p>
        </div>
      </main>
    )
  }

  if (session && !accountAccess?.approved) {
    return <PendingApproval email={session.user.email} requested={accountAccess.requested} onLogout={logout} />
  }

  const data = state.dados[key] || { saidas: [], entradas: [] }
  const years = [...new Set([...state.mesesLista.map(m => Number(m.slice(0, 4))), selectedYear])].sort()
  const { receivedIncome: totalIn, pendingIncome: pendingIn, paidExpenses: paid, pendingExpenses: pendingOut, currentBalance, projectedBalance } = financialSummary(data)

  const totalExpenses = paid + pendingOut
  const paidPercent = totalExpenses > 0 ? Math.round((paid / totalExpenses) * 100) : 0
  const totalItems = data.entradas.length + data.saidas.length
  const pendingCount =
    data.entradas.filter(i => i.recebida === false).length +
    data.saidas.filter(i => !i.paga).length

  const visibleEntries = sortEntries(hidePaid ? data.entradas.filter(i => i.recebida === false) : data.entradas)
  const visibleExpenses = sortExpenses(hidePaid ? data.saidas.filter(i => !i.paga) : data.saidas)

  function updateMonth(fn) {
    const updated = fn(data)
    return persist({ ...state, dados: { ...state.dados, [key]: updated } })
  }

  function addIncome(e) {
    e?.preventDefault()
    const valor = parseCurrency(income.valor)
    if (!income.desc.trim() || !Number.isFinite(valor) || valor <= 0) {
      setStatus('Informe uma descrição e um valor válido.')
      return
    }
    const item = {
      id: id(),
      desc: income.desc.trim(),
      valor,
      tipo: income.tipo,
      recebida: income.tipo !== 'devem',
      parcelaAtual: income.tipo === 'devem' ? Number(income.parcelaAtual || 1) : 1,
      parcelaTotal: income.tipo === 'devem' ? Number(income.parcelaTotal || 1) : 1
    }
    try {
      if (!persist(scheduleIncome(state, key, item))) return
    } catch (error) {
      setStatus(error.message)
      return
    }
    setIncome({ desc: '', valor: '', tipo: 'salario', parcelaAtual: 1, parcelaTotal: 1 })
    setNewEntryOpen(false)
  }

  function addExpense(e) {
    e?.preventDefault()
    const valor = parseCurrency(expense.valor)
    if (!expense.desc.trim() || !Number.isFinite(valor) || valor <= 0) {
      setStatus('Informe uma descrição e um valor válido.')
      return
    }
    const details = expense.tipo === 'cartao' ? expense.detalhes : []
    if (cardDetailSummary(valor, details).exceeds) {
      setStatus('Os subvalores não podem ultrapassar o total do cartão.')
      return
    }
    const parcelaAtual = expense.tipo === 'divida' ? Number(expense.parcelaAtual || 1) : 1
    const parcelaTotal = expense.tipo === 'divida' ? Number(expense.parcelas) : 1
    if (!validInstallments({ parcelaAtual, parcelaTotal })) {
      setStatus('Informe de 1 a 120 parcelas.')
      return
    }
    const item = {
      id: id(),
      desc: expense.desc.trim(),
      valor,
      tipo: expense.tipo,
      paga: false,
      parcelaAtual,
      parcelaTotal,
      detalhes: details
    }
    try {
      const next = expense.tipo === 'cartao'
        ? scheduleCard(state, key, item)
        : scheduleExpense(state, key, item)
      if (!persist(next)) return
    } catch (error) {
      setStatus(error.message)
      return
    }
    setExpense({ desc: '', valor: '', tipo: 'fixa', parcelas: 1, parcelaAtual: 1, detalhes: [] })
    setNewExpenseOpen(false)
  }

  function advance() {
    const target = nextMonth(key)
    const next = ensureMonths(state, key, target)
    setYear(Number(target.slice(0, 4)))
    persist({ ...next, mesAtual: target })
  }

  function deleteMonth(target) {
    if (state.mesesLista.length === 1) return
    const list = state.mesesLista.filter(m => m !== target)
    const dados = { ...state.dados }
    delete dados[target]
    const current = target === key ? (list.find(m => m < target) || list[0]) : key
    setConfirmDelete(null)
    setYear(Number(current.slice(0, 4)))
    persist({ ...state, mesesLista: list, mesAtual: current, dados })
  }

  function deleteItem(kind, item) {
    setRemoving({ kind, item })
  }

  function confirmRemoval(scope) {
    const result = deleteEntries(state, key, removing.kind, removing.item, scope)
    if (persist(result.state)) {
      setUndo(result.undo)
      setRemoving(null)
    }
  }

  function postpone(item) {
    try {
      const result = postponeIncome(state, key, item.id)
      if (persist(result.state)) setUndo(result.undo)
    } catch (error) {
      setStatus(error.message)
    }
  }

  function restoreUndo() {
    try {
      if (undo && persist(undo.type === 'postpone' ? undoPostponement(state, undo) : undoDeletion(state, undo))) {
        setUndo(null)
      }
    } catch (error) {
      setStatus(error.message)
    }
  }

  function saveEdit(item, scope) {
    try {
      const next =
        editing.kind === 'saidas' && item.tipo === 'cartao' && scope === 'future'
          ? scheduleCard(state, key, item, editing.item)
          : editEntries(state, key, editing.kind, editing.item, item, scope)
      if (persist(next)) setEditing(null)
    } catch (error) {
      setStatus(error.message)
    }
  }

  function previewRestore(imported) {
    const checked = validateLedgerState(imported)
    if (!checked.valid) {
      setStatus(checked.message)
      return
    }
    setRestore(imported)
  }

  function confirmRestore() {
    exportLedger()
    if (persist(restore)) {
      setYear(Number(restore.mesAtual.slice(0, 4)))
      setUndo(null)
      setRestore(null)
      setStatus('Backup restaurado. A versão anterior foi exportada.')
    }
  }

  function chooseCloud() {
    exportLedger()
    controller.resolve(false)
  }

  function chooseLocal() {
    controller.resolve(true)
  }

  function exportLedger() {
    downloadJson(
      JSON.stringify({ format: 'caderno-de-contas', version: 1, exportedAt: new Date().toISOString(), state }, null, 2),
      `caderno-de-contas-${key}.json`
    )
    setStatus('Backup exportado.')
  }

  async function importLedger(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('O backup excede 10 MB.')
      const parsed = JSON.parse(await file.text())
      if (parsed.state && (parsed.format !== 'caderno-de-contas' || parsed.version !== 1)) {
        throw new Error('Formato ou versão de backup não suportado.')
      }
      previewRestore(parsed.state || parsed)
    } catch (error) {
      setStatus(error.message || 'Não foi possível importar este arquivo.')
    }
  }

  async function openHistory() {
    if (!session?.user) {
      setStatus('Entre na sua conta para consultar o histórico na nuvem.')
      return
    }
    setStatus('Carregando histórico...')
    try {
      setHistory(await loadCloudHistory(session.user.id))
      setStatus('')
    } catch {
      setStatus('Não foi possível carregar o histórico.')
    }
  }

  async function installApp() {
    if (!installPrompt) return
    await installPrompt.prompt()
    setInstallPrompt(null)
  }

  const syncLabel = !online
    ? 'Offline'
    : session
      ? 'Sincronizado'
      : 'Local (este dispositivo)'

  return (
    <div id="app" className="app-shell">
      <a className="sr-only" href={view === 'ledger' ? '#view-ledger' : '#view-debtors'}>
        Pular para o conteúdo
      </a>

      <aside className="app-sidebar">
        <div className="sidebar-top">
          <div className="sidebar-brand-bar">
            <div className="brand-group">
              <div className="brand-icon" aria-hidden="true">
                <Wallet size={16} />
              </div>
              <div className="brand-text">
                <h1 className="brand-title">Caderno de Contas</h1>
                <p className="brand-subtitle">{longLabel(key)}</p>
              </div>
            </div>

            <div ref={mobileNavRef} className="segmented-track mobile-nav-wrap" role="tablist" aria-label="Páginas">
              <div ref={mobileNavPillRef} className="sliding-pill" />
              <button
                type="button"
                data-nav="ledger"
                role="tab"
                aria-selected={view === 'ledger'}
                className={`nav-btn-mobile ${view === 'ledger' ? 'is-active' : ''}`}
                onClick={() => setView('ledger')}
              >
                Contas
              </button>
              <button
                type="button"
                data-nav="debtors"
                role="tab"
                aria-selected={view === 'debtors'}
                className={`nav-btn-mobile ${view === 'debtors' ? 'is-active' : ''}`}
                onClick={() => setView('debtors')}
              >
                Devedores
              </button>
            </div>
          </div>

          <div className="sidebar-desktop-nav-wrap">
            <nav ref={desktopNavRef} aria-label="Páginas principais" className="sidebar-nav-track">
              <div ref={desktopNavPillRef} className="sidebar-nav-pill" />
              <button
                type="button"
                data-nav="ledger"
                aria-current={view === 'ledger' ? 'page' : undefined}
                className={`nav-btn-desktop tactile ${view === 'ledger' ? 'is-active' : ''}`}
                onClick={() => setView('ledger')}
              >
                <span className="nav-btn-label">
                  <BookOpen size={15} aria-hidden="true" />
                  <span>Caderno de contas</span>
                </span>
              </button>

              <button
                type="button"
                data-nav="debtors"
                aria-current={view === 'debtors' ? 'page' : undefined}
                className={`nav-btn-desktop tactile ${view === 'debtors' ? 'is-active' : ''}`}
                onClick={() => setView('debtors')}
              >
                <span className="nav-btn-label">
                  <Users size={15} aria-hidden="true" />
                  <span>Devedores</span>
                </span>
                <span className="nav-count-badge">{(state.devedores || []).length}</span>
              </button>
            </nav>
          </div>

          <div className="sidebar-quick-wrap">
            <div className="quick-card">
              <div className="quick-card-head">
                <span className="quick-card-label">Resumo rápido</span>
                <span className="quick-card-month">{monthLabel(key)}</span>
              </div>
              <div className="quick-rows">
                <div className="quick-row">
                  <span>Lançamentos</span>
                  <strong>{totalItems}</strong>
                </div>
                <div className="quick-row">
                  <span>Pendentes</span>
                  <strong className={pendingCount > 0 ? 'quick-pending-val' : ''}>{pendingCount}</strong>
                </div>
                <div className="quick-row quick-row-divider">
                  <span>Saídas pagas</span>
                  <strong>{paidPercent}%</strong>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="sidebar-footer">
          <div
            className="sync-indicator"
            role="status"
            aria-live="polite"
            title={session && lastSync ? `Última sincronização: ${new Date(lastSync).toLocaleString('pt-BR')}` : syncLabel}
          >
            <span className={`sync-dot ${!online ? 'is-offline' : !session ? 'is-local' : ''}`} aria-hidden="true" />
            <span>{syncLabel}</span>
          </div>
          <span className="version-tag">v2.1</span>
        </div>
      </aside>

      <div className="app-main-col">
        <header className="app-topbar">
          {view === 'ledger' ? (
            <div className="topbar-months-wrap">
              <div className="months-scroll">
                <nav ref={monthTrackRef} aria-label="Meses do caderno" className="segmented-track">
                  <div ref={monthPillRef} className="sliding-pill" />
                  {months.map(m => (
                    <span className={`month-chip ${m === key ? 'is-active' : ''}`} key={m}>
                      <button
                        type="button"
                        className="month-chip-btn"
                        aria-current={m === key ? 'page' : undefined}
                        onClick={() => persist({ ...state, mesAtual: m })}
                      >
                        {monthLabel(m)}
                      </button>
                      {state.mesesLista.length > 1 && (
                        <button
                          type="button"
                          className="month-chip-del"
                          aria-label={`Excluir ${longLabel(m)}`}
                          onClick={() => setConfirmDelete(m)}
                        >
                          <X size={12} aria-hidden="true" />
                        </button>
                      )}
                    </span>
                  ))}
                  <button type="button" className="month-add-btn" title="Adicionar próximo mês" onClick={advance}>
                    <Plus size={13} aria-hidden="true" />
                    <span>mês</span>
                  </button>
                </nav>
              </div>
            </div>
          ) : (
            <div className="topbar-debtors-caption">
              Acordos, juros mensais, pagamentos recebidos e evolução
            </div>
          )}

          <div className="topbar-controls">
            <div>
              <label className="sr-only" htmlFor="year-select">Selecionar ano</label>
              <select
                id="year-select"
                className="field-select is-compact"
                value={selectedYear}
                onChange={e => {
                  const y = Number(e.target.value)
                  setYear(y)
                  const first = state.mesesLista.find(m => Number(m.slice(0, 4)) === y)
                  if (first) persist({ ...state, mesAtual: first })
                }}
              >
                {years.map(y => <option key={y}>{y}</option>)}
              </select>
            </div>

            <div className="topbar-controls-right">
              {accountAccess?.is_admin && (
                <button type="button" className="btn-surface tactile" onClick={openAdmin}>
                  <ShieldCheck size={14} aria-hidden="true" />
                  <span>Aprovações</span>
                </button>
              )}
              <button
                type="button"
                className="btn-surface tactile"
                onClick={() => (session ? logout() : setAuthOpen(true))}
              >
                {session ? (
                  <>
                    <LogOut size={14} aria-hidden="true" />
                    <span>Sair</span>
                  </>
                ) : (
                  <>
                    <LogIn size={14} aria-hidden="true" />
                    <span>Entrar</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </header>

        {view === 'debtors' ? (
          <main id="view-debtors" className="view-container">
            <Debtors
              key={session?.user?.id || 'local'}
              debts={state.devedores || []}
              onChange={devedores => persist({ ...state, devedores })}
              notify={setStatus}
            />
          </main>
        ) : (
          <main id="view-ledger" className="view-container">
            <div className="ledger-content-inner">
              {conflict && (
                <div className="app-banner is-warning" role="alert">
                  <div className="app-banner-text">
                    <strong>Alterações diferentes foram feitas em dois dispositivos.</strong>
                    <span>Nenhuma versão foi apagada. Escolha qual deseja manter.</span>
                  </div>
                  <div className="app-banner-actions">
                    <button type="button" className="btn-primary tactile" onClick={chooseCloud}>Usar versão da nuvem</button>
                    <button type="button" className="btn-surface tactile" onClick={chooseLocal}>Manter minhas alterações</button>
                  </div>
                </div>
              )}

              <LegacyNotice backup={controller.legacy} onDownload={() => downloadJson(controller.legacy, 'backup-local-anterior.json')} />

              {confirmDelete && (
                <div className="app-banner is-danger" role="alert">
                  <div className="app-banner-text">
                    <span>Excluir <strong>{longLabel(confirmDelete)}</strong> e todas as contas dele?</span>
                  </div>
                  <div className="app-banner-actions">
                    <button type="button" className="btn-primary tactile" style={{ background: 'var(--out)' }} onClick={() => deleteMonth(confirmDelete)}>
                      Excluir
                    </button>
                    <button type="button" className="btn-surface tactile" onClick={() => setConfirmDelete(null)}>
                      Cancelar
                    </button>
                  </div>
                </div>
              )}

              <div className="ledger-toolbar">
                <div className="toolbar-left">
                  <div ref={layoutTrackRef} className="segmented-track" role="group" aria-label="Modo de visualização">
                    <div ref={layoutPillRef} className="sliding-pill" />
                    <button
                      type="button"
                      data-layout="split"
                      className={`layout-mode-btn ${layoutMode === 'split' ? 'is-active' : ''}`}
                      onClick={() => setLayoutMode('split')}
                    >
                      <Columns2 size={13} aria-hidden="true" />
                      <span>Lado a lado</span>
                    </button>
                    <button
                      type="button"
                      data-layout="single"
                      className={`layout-mode-btn ${layoutMode === 'single' ? 'is-active' : ''}`}
                      onClick={() => setLayoutMode('single')}
                    >
                      <List size={13} aria-hidden="true" />
                      <span>Lista única</span>
                    </button>
                  </div>

                  {hidePaid && (
                    <button type="button" className="filter-chip tactile" onClick={() => setHidePaid(false)}>
                      <span>Apenas pendentes</span>
                      <span aria-hidden="true">×</span>
                    </button>
                  )}
                </div>

                <div className="popover-anchor" ref={moreRef}>
                  <button
                    type="button"
                    className={`btn-surface tactile ${moreOpen ? 'is-expanded' : ''}`}
                    aria-expanded={moreOpen}
                    aria-haspopup="menu"
                    onClick={() => setMoreOpen(v => !v)}
                  >
                    <span>Mais ações</span>
                    <ChevronDown size={13} className="chevron-rot" aria-hidden="true" />
                  </button>

                  <div className={`popover-menu ${moreOpen ? 'open' : ''}`} role="menu">
                    <button
                      type="button"
                      role="menuitem"
                      className="popover-item tactile"
                      onClick={() => { setHidePaid(v => !v); setMoreOpen(false) }}
                    >
                      {hidePaid ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}
                      <span>{hidePaid ? 'Mostrar pagos' : 'Ocultar pagos'}</span>
                    </button>
                    <div className="popover-divider" />
                    <button
                      type="button"
                      role="menuitem"
                      className="popover-item tactile"
                      onClick={() => { exportLedger(); setMoreOpen(false) }}
                    >
                      <Download size={14} aria-hidden="true" />
                      <span>Exportar backup</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="popover-item tactile"
                      onClick={() => { importRef.current?.click(); setMoreOpen(false) }}
                    >
                      <Upload size={14} aria-hidden="true" />
                      <span>Importar backup</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="popover-item tactile"
                      onClick={() => { openHistory(); setMoreOpen(false) }}
                    >
                      <History size={14} aria-hidden="true" />
                      <span>Histórico na nuvem</span>
                    </button>
                    {installPrompt && (
                      <button
                        type="button"
                        role="menuitem"
                        className="popover-item tactile"
                        onClick={() => { installApp(); setMoreOpen(false) }}
                      >
                        <Smartphone size={14} aria-hidden="true" />
                        <span>Instalar aplicativo</span>
                      </button>
                    )}
                    {state.mesesLista.length > 1 && (
                      <>
                        <div className="popover-divider" />
                        <button
                          type="button"
                          role="menuitem"
                          className="popover-item is-danger tactile"
                          onClick={() => { setConfirmDelete(key); setMoreOpen(false) }}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          <span>Excluir mês atual</span>
                        </button>
                      </>
                    )}
                  </div>
                  <input ref={importRef} type="file" aria-label="Selecionar backup JSON" accept="application/json,.json" onChange={importLedger} hidden />
                </div>
              </div>

              <section aria-label="Resumo financeiro" className="summary-shell">
                <div className="summary-grid">
                  <div className="kpi-card kpi-card-hero">
                    <div>
                      <div className="kpi-top">
                        <span className="kpi-label">Saldo atual</span>
                        <span className={`kpi-status-dot ${currentBalance < 0 ? 'is-neg' : ''}`} aria-hidden="true" />
                      </div>
                      <div className={`kpi-value ${currentBalance < 0 ? 'is-out' : ''}`}>{money(currentBalance)}</div>
                    </div>
                    <div className="kpi-sub">
                      <span className="kpi-sub-label">Entradas recebidas</span>
                      <span className="kpi-sub-val">{money(totalIn)}</span>
                    </div>
                  </div>

                  <div className="kpi-card">
                    <div>
                      <div className="kpi-top">
                        <span className="kpi-label">Despesas pendentes</span>
                      </div>
                      <div className={`kpi-value ${pendingOut > 0 ? 'is-out' : ''}`}>{money(pendingOut)}</div>
                    </div>
                    <div className="kpi-sub">
                      <span className="kpi-sub-label">Despesas pagas</span>
                      <span className="kpi-sub-val">{money(paid)}</span>
                    </div>
                  </div>

                  <div className="kpi-card kpi-card-split">
                    <div>
                      <div className="kpi-top">
                        <span className="kpi-label">Saldo previsto</span>
                      </div>
                      <div className={`kpi-value ${projectedBalance < 0 ? 'is-out' : 'is-in'}`}>{money(projectedBalance)}</div>
                    </div>
                    <div className="kpi-sub">
                      <span className="kpi-sub-label">Entradas pendentes</span>
                      <span className="kpi-sub-val">{money(pendingIn)}</span>
                    </div>
                  </div>
                </div>
              </section>

              <div className="progress-row" role="img" aria-label={`${paidPercent}% das saídas pagas`}>
                <div className="progress-track">
                  <div className="progress-fill" style={{ transform: `scaleX(${paidPercent / 100})` }} />
                </div>
                <small className="progress-label">{paidPercent}% das saídas pagas</small>
              </div>

              <div className={`ledger-sections ${layoutMode === 'split' ? 'is-split' : 'is-single'}`}>
                <section className="ledger-section sec-entradas">
                  <div className="section-head">
                    <h2 className="section-title">
                      <ArrowUpCircle size={16} className="section-icon-in" aria-hidden="true" />
                      <span>Entradas</span>
                    </h2>
                    <span className="section-total">{money(totalIn + pendingIn)}</span>
                  </div>

                  <div className="list-header is-entrada" aria-hidden="true">
                    <span />
                    <span>Nome</span>
                    <span className="col-center">Parcelas</span>
                    <span>Categoria</span>
                    <span />
                    <span className="col-right">Valor</span>
                  </div>

                  <div className="list-body">
                    {visibleEntries.length === 0 ? (
                      <p className="empty-state">{hidePaid ? 'Nenhuma entrada pendente neste mês.' : 'Nenhuma entrada neste mês ainda.'}</p>
                    ) : (
                      visibleEntries.map(item => (
                        <LedgerRow
                          key={item.id}
                          item={item}
                          types={IN_TYPES}
                          nextLabel={monthLabel(nextMonth(key))}
                          onPostpone={() => postpone(item)}
                          onToggle={() =>
                            updateMonth(m => ({
                              ...m,
                              entradas: m.entradas.map(i => (i.id === item.id ? { ...i, recebida: i.recebida === false } : i))
                            }))
                          }
                          onEdit={() => setEditing({ kind: 'entradas', item })}
                          onDelete={() => deleteItem('entradas', item)}
                        />
                      ))
                    )}
                  </div>

                  <div className="disclosure-wrap">
                    <button
                      type="button"
                      aria-expanded={newEntryOpen}
                      className={`disclosure-trigger tactile ${newEntryOpen ? 'is-expanded' : ''}`}
                      onClick={() => setNewEntryOpen(v => !v)}
                    >
                      <Plus size={14} className="chevron-rot" aria-hidden="true" />
                      <span>Nova entrada</span>
                    </button>

                    <div className={`grid-accordion ${newEntryOpen ? 'is-open' : ''}`}>
                      <div className="grid-accordion-inner">
                        <EntryForm value={income} setValue={setIncome} onAdd={addIncome} />
                      </div>
                    </div>
                  </div>
                </section>

                <section className="ledger-section sec-saidas">
                  <div className="section-head">
                    <h2 className="section-title">
                      <ArrowDownCircle size={16} className="section-icon-out" aria-hidden="true" />
                      <span>Saídas</span>
                    </h2>
                    <span className="section-total">{money(totalExpenses)}</span>
                  </div>

                  <div className="list-header is-saida" aria-hidden="true">
                    <span />
                    <span>Nome</span>
                    <span>Categoria</span>
                    <span />
                    <span className="col-right">Valor</span>
                  </div>

                  <div className="list-body">
                    {visibleExpenses.length === 0 ? (
                      <p className="empty-state">{hidePaid ? 'Nenhuma saída pendente neste mês.' : 'Nenhuma saída neste mês ainda.'}</p>
                    ) : (
                      visibleExpenses.map(item => (
                        <LedgerRow
                          key={item.id}
                          item={item}
                          types={OUT_TYPES}
                          expense
                          onToggle={() =>
                            updateMonth(m => ({
                              ...m,
                              saidas: m.saidas.map(i => (i.id === item.id ? { ...i, paga: !i.paga } : i))
                            }))
                          }
                          onEdit={() => setEditing({ kind: 'saidas', item })}
                          onDelete={() => deleteItem('saidas', item)}
                        />
                      ))
                    )}
                  </div>

                  <div className="disclosure-wrap">
                    <button
                      type="button"
                      aria-expanded={newExpenseOpen}
                      className={`disclosure-trigger tactile ${newExpenseOpen ? 'is-expanded' : ''}`}
                      onClick={() => setNewExpenseOpen(v => !v)}
                    >
                      <Plus size={14} className="chevron-rot" aria-hidden="true" />
                      <span>Nova saída</span>
                    </button>

                    <div className={`grid-accordion ${newExpenseOpen ? 'is-open' : ''}`}>
                      <div className="grid-accordion-inner">
                        <ExpenseForm value={expense} setValue={setExpense} onAdd={addExpense} />
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            </div>
          </main>
        )}
      </div>

      {authOpen && <AuthDialog onClose={() => setAuthOpen(false)} />}
      {recoveryOpen && <PasswordDialog onClose={() => setRecoveryOpen(false)} />}
      {editing && <EditDrawer edit={editing} monthTitle={longLabel(key)} onSave={saveEdit} onClose={() => setEditing(null)} />}
      {history && (
        <HistoryDialog
          items={history}
          onClose={() => setHistory(null)}
          onRestore={item => {
            setHistory(null)
            previewRestore(item.state)
          }}
        />
      )}
      {restore && (
        <ModalShell titleId="restore-title" onClose={() => setRestore(null)}>
          <h2 id="restore-title" className="drawer-title">Confirmar restauração</h2>
          <p className="drawer-sub" style={{ marginTop: '6px' }}>
            Este backup contém {backupSummary(restore).months} meses, {backupSummary(restore).entries} lançamentos e {backupSummary(restore).debtors} devedores.
          </p>
          <p className="drawer-sub" style={{ marginTop: '6px' }}>
            O caderno atual será substituído. Antes, uma cópia dele será baixada. Guarde esse arquivo.
          </p>
          <div className="modal-foot" style={{ gap: '8px', marginTop: '16px' }}>
            <button type="button" className="btn-surface tactile" onClick={() => setRestore(null)}>Cancelar</button>
            <button type="button" className="btn-primary tactile" onClick={confirmRestore}>Exportar atual e restaurar</button>
          </div>
        </ModalShell>
      )}
      {removing && (
        <ModalShell titleId="remove-title" onClose={() => setRemoving(null)}>
          <h2 id="remove-title" className="drawer-title">Excluir {removing.item.desc}?</h2>
          <p className="drawer-sub" style={{ marginTop: '6px' }}>
            Os próximos já pagos ou recebidos serão preservados.
          </p>
          <div className="modal-actions-col">
            <button type="button" className="btn-primary tactile" style={{ background: 'var(--out)' }} onClick={() => confirmRemoval('one')}>
              Somente este lançamento
            </button>
            {['fixa', 'divida', 'devem', 'cartao'].includes(removing.item.tipo) && (
              <button type="button" className="btn-surface tactile" style={{ color: 'var(--out)' }} onClick={() => confirmRemoval('future')}>
                Este e os próximos pendentes
              </button>
            )}
            <button type="button" className="btn-surface tactile" onClick={() => setRemoving(null)}>
              Cancelar
            </button>
          </div>
        </ModalShell>
      )}
      {adminOpen && <AdminDialog items={pendingAccounts} onApprove={approve} onClose={() => setAdminOpen(false)} />}

      {(undo || status) && (
        <div className="sonner-stack" aria-live="polite" aria-atomic="false">
          {undo && (
            <div className="sonner-toast is-visible" role="status">
              <span className="toast-dot" aria-hidden="true" />
              <span className="toast-msg">
                “{undo.label}” {undo.type === 'postpone' ? `foi transferido para ${monthLabel(undo.target)}.` : 'foi removido.'}
              </span>
              <button type="button" className="toast-undo-btn" onClick={restoreUndo}>Desfazer</button>
              <button type="button" className="btn-icon" aria-label="Fechar aviso" onClick={() => setUndo(null)}>
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          )}
          {status && !undo && (
            <div className="sonner-toast is-visible" role="status">
              <span className="toast-dot" aria-hidden="true" />
              <span className="toast-msg">{status}</span>
              <button type="button" className="btn-icon" aria-label="Fechar aviso" onClick={() => setStatus('')}>
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function ModalShell({ titleId, onClose, children }) {
  const ref = useRef(null)
  useEffect(() => {
    const previous = document.activeElement
    const dialog = ref.current
    const focusable = dialog?.querySelectorAll('button,input,select,[tabindex]:not([tabindex="-1"])')
    focusable?.[0]?.focus()
    function keys(event) {
      if (event.key === 'Escape') onClose()
      if (event.key === 'Tab' && focusable?.length) {
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    dialog?.addEventListener('keydown', keys)
    return () => {
      dialog?.removeEventListener('keydown', keys)
      previous?.focus?.()
    }
  }, [onClose])

  return (
    <div className="modal-overlay is-open" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <div ref={ref} className="modal-card" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <button type="button" className="btn-icon modal-close-abs tactile" aria-label="Fechar" onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </button>
        {children}
      </div>
    </div>
  )
}

function PendingApproval({ email, requested, onLogout }) {
  return (
    <main className="approval-page">
      <div className="approval-card">
        <ShieldCheck size={24} style={{ color: 'var(--in)' }} aria-hidden="true" />
        <h1>{requested ? 'Conta aguardando aprovação' : 'Acesso ao Dividas não solicitado'}</h1>
        <p>
          {requested ? (
            <>O cadastro de <strong>{email}</strong> aguarda a liberação do administrador.</>
          ) : (
            <>Sua conta não tem acesso ao Dividas. As aprovações de cada aplicativo são separadas.</>
          )}
        </p>
        {!requested && (
          <p>
            <a href="https://comanda-garcom.vercel.app/">Abrir Comanda Garçom</a>
          </p>
        )}
        <div className="approval-actions">
          <button type="button" className="btn-surface tactile" onClick={() => window.location.reload()}>
            Verificar aprovação
          </button>
          <button type="button" className="btn-primary tactile" onClick={onLogout}>
            <LogOut size={14} aria-hidden="true" />
            <span>Sair</span>
          </button>
        </div>
      </div>
    </main>
  )
}

function AdminDialog({ items, onApprove, onClose }) {
  const [busy, setBusy] = useState(null)
  const [message, setMessage] = useState('')
  async function approve(item) {
    setBusy(item.app + item.user_id)
    setMessage('')
    try {
      await onApprove(item.user_id, item.app)
      setMessage('Acesso aprovado somente para ' + (item.app === 'comanda' ? 'Comanda' : 'Dividas') + '.')
    } catch {
      setMessage('Não foi possível aprovar. Tente novamente.')
    } finally {
      setBusy(null)
    }
  }
  return (
    <ModalShell titleId="admin-title" onClose={onClose}>
      <h2 id="admin-title" className="drawer-title">Aprovar contas</h2>
      <p className="drawer-sub" style={{ marginTop: '4px' }}>
        Confira a identidade da pessoa antes de aprovar. Cada aprovação libera apenas o aplicativo indicado.
      </p>
      {items.length === 0 ? (
        <p className="empty-state">Nenhuma solicitação pendente.</p>
      ) : (
        <div className="approvals-list">
          {items.map(item => (
            <div className="approval-item" key={item.app + item.user_id}>
              <div className="approval-info">
                <span className="approval-email">{item.email}</span>
                <span className="approval-date">
                  {item.app === 'comanda' ? 'Comanda Garçom' : 'Dividas'} · {new Date(item.created_at).toLocaleString('pt-BR')}
                </span>
              </div>
              <button
                type="button"
                className="btn-primary tactile"
                disabled={!!busy}
                onClick={() => approve(item)}
              >
                {busy === item.app + item.user_id ? 'Aprovando…' : 'Aprovar'}
              </button>
            </div>
          ))}
        </div>
      )}
      <p className="modal-status" role="status">{message}</p>
    </ModalShell>
  )
}

function authError(error) {
  const text = error?.message || 'Não foi possível concluir. Tente novamente.'
  if (/invalid login credentials/i.test(text)) return 'E-mail ou senha incorretos.'
  if (/email not confirmed/i.test(text)) return 'Confirme seu e-mail antes de entrar.'
  if (/password should be at least/i.test(text)) return 'A senha precisa ter pelo menos 8 caracteres.'
  if (/user already registered/i.test(text)) return 'Este e-mail já possui uma conta.'
  if (/rate limit|security purposes/i.test(text)) return 'O serviço de e-mail atingiu o limite de envio. Tente mais tarde.'
  return text
}

function AuthDialog({ onClose }) {
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [awaiting, setAwaiting] = useState(false)
  const [message, setMessage] = useState('')

  function changeMode(next) {
    setMode(next)
    setAwaiting(false)
    setPassword('')
    setConfirm('')
    setMessage('')
  }
  async function login() {
    if (!email || !password) {
      setMessage('Informe o e-mail e a senha.')
      return
    }
    setMessage('Entrando...')
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) {
      setMessage(authError(error))
      return
    }
    onClose()
  }
  async function signup() {
    if (!email || password.length < 8) {
      setMessage('Use uma senha com pelo menos 8 caracteres.')
      return
    }
    if (password !== confirm) {
      setMessage('As senhas não são iguais.')
      return
    }
    setMessage('Criando conta...')
    const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin } })
    if (error) {
      setMessage(authError(error))
      return
    }
    if (data.session) {
      onClose()
      return
    }
    setAwaiting(true)
    setMessage('Confirme o e-mail e clique em “Já confirmei”. Depois disso, a conta aguardará aprovação do administrador.')
  }
  async function magic() {
    if (!email) {
      setMessage('Informe o seu e-mail.')
      return
    }
    setMessage('Enviando...')
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.origin } })
    setMessage(error ? authError(error) : 'Link enviado. Abra-o no navegador em que deseja entrar.')
  }
  async function reset() {
    if (!email) {
      setMessage('Informe o seu e-mail.')
      return
    }
    setMessage('Enviando...')
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
    setMessage(error ? authError(error) : 'Enviamos um link para você definir uma nova senha.')
  }
  const submit = mode === 'login' ? login : mode === 'signup' ? (awaiting ? login : signup) : magic

  return (
    <ModalShell titleId="auth-title" onClose={onClose}>
      <h2 id="auth-title" className="drawer-title">Sincronize seu caderno</h2>
      <div className="auth-tabs" role="tablist" aria-label="Forma de acesso">
        <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => changeMode('login')}>Entrar</button>
        <button type="button" className={mode === 'signup' ? 'active' : ''} onClick={() => changeMode('signup')}>Criar conta</button>
        <button type="button" className={mode === 'magic' ? 'active' : ''} onClick={() => changeMode('magic')}>Link por e-mail</button>
      </div>
      <div className="modal-form-stack">
        <label className="field-label">
          E-mail
          <input className="field-input" type="email" autoComplete="email" placeholder="voce@exemplo.com" value={email} disabled={awaiting} onChange={e => setEmail(e.target.value)} />
        </label>
        {mode !== 'magic' && (
          <label className="field-label">
            Senha
            <input
              className="field-input"
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              minLength={mode === 'login' ? 1 : 8}
              value={password}
              onChange={e => setPassword(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && submit()}
            />
          </label>
        )}
        {mode === 'signup' && !awaiting && (
          <label className="field-label">
            Confirmar senha
            <input
              className="field-input"
              type="password"
              autoComplete="new-password"
              minLength={8}
              value={confirm}
              onChange={e => setConfirm(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && signup()}
            />
          </label>
        )}
        <button type="button" className="btn-primary tactile" onClick={submit}>
          {mode === 'login' ? 'Entrar' : mode === 'signup' ? (awaiting ? 'Já confirmei' : 'Criar conta') : 'Enviar link de acesso'}
        </button>
        {mode === 'login' && (
          <button type="button" className="btn-surface tactile" onClick={reset}>Esqueci minha senha</button>
        )}
      </div>
      <p className="modal-status" aria-live="polite">{message}</p>
    </ModalShell>
  )
}

function PasswordDialog({ onClose }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [message, setMessage] = useState('')
  async function save() {
    if (password.length < 8) {
      setMessage('Use uma senha com pelo menos 8 caracteres.')
      return
    }
    if (password !== confirm) {
      setMessage('As senhas não são iguais.')
      return
    }
    setMessage('Salvando...')
    const { error } = await supabase.auth.updateUser({ password })
    if (error) {
      setMessage(authError(error))
      return
    }
    onClose()
  }
  return (
    <ModalShell titleId="password-title" onClose={onClose}>
      <h2 id="password-title" className="drawer-title">Defina sua nova senha</h2>
      <p className="drawer-sub" style={{ marginTop: '4px' }}>Depois de salvar, você poderá entrar com esta senha em qualquer navegador.</p>
      <div className="modal-form-stack">
        <label className="field-label">
          Nova senha
          <input className="field-input" type="password" autoComplete="new-password" minLength="8" value={password} onChange={e => setPassword(e.target.value)} />
        </label>
        <label className="field-label">
          Confirmar senha
          <input className="field-input" type="password" autoComplete="new-password" minLength="8" value={confirm} onChange={e => setConfirm(e.target.value)} onKeyDown={e => e.key === 'Enter' && save()} />
        </label>
        <button type="button" className="btn-primary tactile" onClick={save}>Salvar nova senha</button>
      </div>
      <p className="modal-status" aria-live="polite">{message}</p>
    </ModalShell>
  )
}

function EditDrawer({ edit, monthTitle, onSave, onClose }) {
  const expense = edit.kind === 'saidas'
  const [item, setItem] = useState({ ...edit.item })
  const [value, setValue] = useState(String(edit.item.valor).replace('.', ','))
  const [error, setError] = useState('')
  const [scope, setScope] = useState(edit.item.tipo === 'cartao' ? 'future' : 'one')
  const types = expense ? OUT_TYPES : IN_TYPES
  const ref = useRef(null)

  useEffect(() => {
    const previous = document.activeElement
    const panel = ref.current
    const focusable = panel?.querySelectorAll('button,input,select,[tabindex]:not([tabindex="-1"])')
    focusable?.[0]?.focus()
    const onKey = e => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      previous?.focus?.()
    }
  }, [onClose])

  function save(e) {
    e.preventDefault()
    const valor = parseCurrency(value)
    if (!item.desc.trim() || !Number.isFinite(valor) || valor <= 0) {
      setError('Informe uma descrição e um valor válido.')
      return
    }
    if (!validInstallments(item)) {
      setError('Confira a parcela atual e o total (até 120).')
      return
    }
    if (expense && item.tipo === 'cartao' && cardDetailSummary(valor, item.detalhes).exceeds) {
      setError('Os subvalores ultrapassam o total do cartão.')
      return
    }
    onSave({ ...item, desc: item.desc.trim(), valor }, scope)
  }

  return (
    <div className="vaul-overlay is-open" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className="vaul-panel" role="dialog" aria-modal="true" aria-labelledby="drawer-title">
        <div className="sheet-handle-bar" aria-hidden="true">
          <span className="sheet-handle-pill" />
        </div>

        <div className="drawer-head">
          <div>
            <h2 id="drawer-title" className="drawer-title">Editar lançamento</h2>
            <p className="drawer-sub">{monthTitle}</p>
          </div>
          <button type="button" className="btn-icon tactile" aria-label="Fechar painel" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <form className="drawer-form" onSubmit={save}>
          <div className="drawer-fields">
            <label className="field-label">
              Descrição
              <input className="field-input" value={item.desc} onChange={e => setItem({ ...item, desc: e.target.value })} />
            </label>

            <div className="grid-2">
              <label className="field-label">
                {item.tipo === 'cartao' ? 'Total desta fatura' : 'Valor (R$)'}
                <MoneyInput className="field-input" inputMode="decimal" value={value} onChange={e => setValue(e.target.value)} />
              </label>
              <label className="field-label">
                Categoria
                <select
                  className="field-select"
                  disabled={expense && edit.item.tipo === 'cartao'}
                  value={item.tipo}
                  onChange={e => setItem({ ...item, tipo: e.target.value, detalhes: e.target.value === 'cartao' ? item.detalhes : [] })}
                >
                  {Object.entries(types).map(([k, t]) => <option key={k} value={k}>{t[0]}</option>)}
                </select>
              </label>
            </div>

            {(item.tipo === 'divida' || item.tipo === 'devem') && (
              <div className="drawer-box">
                <span className="subpanel-title">Parcelamento</span>
                <div className="grid-2">
                  <label className="field-label">
                    Parcela atual
                    <input className="field-input" type="number" min="1" max="120" value={item.parcelaAtual || 1} onChange={e => setItem({ ...item, parcelaAtual: Number(e.target.value) })} />
                  </label>
                  <label className="field-label">
                    Total de parcelas
                    <input className="field-input" type="number" min="1" max="120" value={item.parcelaTotal || 1} onChange={e => setItem({ ...item, parcelaTotal: Number(e.target.value) })} />
                  </label>
                </div>
              </div>
            )}

            {expense && item.tipo === 'cartao' && (
              <div className="drawer-sub-section">
                <CardDetails total={parseCurrency(value)} details={item.detalhes || []} onChange={detalhes => setItem({ ...item, detalhes })} />
              </div>
            )}

            {['fixa', 'divida', 'devem', 'cartao'].includes(edit.item.tipo) && (
              <label className="field-label">
                Aplicar alterações
                <select className="field-select" value={scope} onChange={e => setScope(e.target.value)}>
                  <option value="one">Somente este lançamento</option>
                  <option value="future">Este e os próximos pendentes</option>
                </select>
                <span className="subpanel-hint">Os próximos já pagos ou recebidos não serão alterados.</span>
              </label>
            )}

            {error && <p className="form-error-msg" role="alert">{error}</p>}
          </div>

          <div className="drawer-foot">
            <button type="submit" className="btn-primary tactile">Salvar alterações</button>
            <button type="button" className="btn-surface tactile" style={{ height: '36px' }} onClick={onClose}>Cancelar</button>
          </div>
        </form>
      </div>
    </div>
  )
}

function HistoryDialog({ items, onClose, onRestore }) {
  return (
    <ModalShell titleId="history-title" onClose={onClose}>
      <h2 id="history-title" className="drawer-title">Histórico na nuvem</h2>
      <p className="drawer-sub" style={{ marginTop: '4px' }}>
        As versões anteriores são criadas automaticamente antes de cada alteração.
      </p>
      {items.length === 0 ? (
        <p className="empty-state">Nenhuma versão anterior disponível.</p>
      ) : (
        <div className="history-list">
          {items.map(item => (
            <div className="history-item" key={item.id}>
              <div className="history-meta">
                <span>Versão {item.version}</span>
                <small>{new Date(item.created_at).toLocaleString('pt-BR')}</small>
              </div>
              <button type="button" className="btn-surface is-sm tactile" onClick={() => onRestore(item)}>
                Restaurar
              </button>
            </div>
          ))}
        </div>
      )}
    </ModalShell>
  )
}

function LedgerRow({ item, types, expense, onToggle, onEdit, onDelete, onPostpone, nextLabel }) {
  const [expanded, setExpanded] = useState(false)
  const type = types[item.tipo] || ['Outro', 'cat-fixa']
  const checked = expense ? item.paga : item.recebida !== false
  const action = expense
    ? (checked ? 'Marcar despesa como pendente' : 'Marcar despesa como paga')
    : (checked ? 'Marcar entrada como pendente' : 'Marcar entrada como recebida')
  const hasDetails = expense && item.tipo === 'cartao' && item.detalhes?.length > 0
  const hasInstallment = item.parcelaTotal > 1

  return (
    <div className={`entry-row ${checked ? 'row-paid' : ''}`}>
      <div className={`row-main ${expense ? 'is-saida' : 'is-entrada'}`}>
        <div className="cell-check">
          <button
            type="button"
            className="check-btn"
            onClick={onToggle}
            aria-label={`${action}: ${item.desc}`}
            aria-pressed={checked}
          >
            <svg viewBox="0 0 12 10" aria-hidden="true">
              <path d="M1.5 5.2L4.5 8.2L10.5 1.8" />
            </svg>
          </button>
        </div>

        <div className="cell-name">
          <span className="entry-desc">{item.desc}</span>
          {!expense && item.tipo === 'devem' && !checked && (
            <button
              type="button"
              className="defer-link defer-wide"
              onClick={onPostpone}
              aria-label={`Adiar ${item.desc} para ${nextLabel}`}
            >
              Adiar para {nextLabel}
            </button>
          )}
          {hasDetails && (
            <button
              type="button"
              className={`subtoggle-btn subtoggle-wide ${expanded ? 'is-expanded' : ''}`}
              aria-expanded={expanded}
              onClick={() => setExpanded(v => !v)}
            >
              <span>{item.detalhes.length} {item.detalhes.length === 1 ? 'item' : 'itens'}</span>
              <ChevronDown size={12} className="chevron-rot" aria-hidden="true" />
            </button>
          )}
        </div>

        {!expense && (
          <div className={`cell-parcelas ${hasInstallment ? '' : 'no-installment'}`}>
            {hasInstallment ? (
              <span className="installment-badge" aria-label={`Parcela ${item.parcelaAtual} de ${item.parcelaTotal}`}>
                {item.parcelaAtual}/{item.parcelaTotal}
              </span>
            ) : (
              <span className="installment-empty">—</span>
            )}
          </div>
        )}

        <div className="cell-cat">
          <span className={`pill ${type[1]}`}>
            <span className="pill-dot" aria-hidden="true" />
            {type[0]}
          </span>
          {expense && hasInstallment && (
            <span className="installment-badge" aria-label={`Parcela ${item.parcelaAtual} de ${item.parcelaTotal}`}>
              {item.parcelaAtual}/{item.parcelaTotal}
            </span>
          )}
        </div>

        {!expense && item.tipo === 'devem' && !checked && (
          <button
            type="button"
            className="defer-link defer-compact"
            onClick={onPostpone}
            aria-label={`Adiar ${item.desc} para ${nextLabel}`}
          >
            Adiar
          </button>
        )}

        {hasDetails && (
          <button
            type="button"
            className={`subtoggle-btn cell-subtoggle-compact ${expanded ? 'is-expanded' : ''}`}
            aria-expanded={expanded}
            onClick={() => setExpanded(v => !v)}
          >
            <span>{item.detalhes.length}</span>
            <ChevronDown size={11} className="chevron-rot" aria-hidden="true" />
          </button>
        )}

        <div className="cell-actions row-hover-fade">
          <button type="button" className="btn-icon tactile" aria-label={`Editar ${item.desc}`} onClick={onEdit}>
            <Pencil size={13} aria-hidden="true" />
          </button>
          <button type="button" className="btn-icon is-danger tactile" aria-label={`Excluir ${item.desc}`} onClick={onDelete}>
            <Trash2 size={13} aria-hidden="true" />
          </button>
        </div>

        <div className="cell-amount">
          <span className={`entry-amount ${expense ? 'is-out' : 'is-in'}`}>{money(item.valor)}</span>
        </div>
      </div>

      {hasDetails && (
        <div className={`grid-accordion ${expanded ? 'is-open' : ''}`}>
          <div className="grid-accordion-inner">
            <div className="subitems-panel" aria-label={`Detalhes de ${item.desc}`}>
              <div className="subitems-guide">
                {item.detalhes.map(detail => (
                  <div className="subitem-row" key={detail.id}>
                    <span className="subitem-arrow" aria-hidden="true">↳</span>
                    <div className="subitem-left">
                      <span className="subitem-name">{detail.desc}</span>
                      {detail.parcelaTotal > 1 && (
                        <span className="installment-badge">{detail.parcelaAtual}/{detail.parcelaTotal}</span>
                      )}
                    </div>
                    <span className="subitem-val">{money(detail.valor)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function EntryForm({ value, setValue, onAdd }) {
  return (
    <form className="create-form" onSubmit={onAdd}>
      <div className="form-main-grid">
        <div className="form-col-desc">
          <input
            className="field-input"
            aria-label="Descrição da entrada"
            placeholder="Nome (ex.: Salário, Jeni Pc)"
            required
            value={value.desc}
            onChange={e => setValue({ ...value, desc: e.target.value })}
          />
        </div>
        <div>
          <MoneyInput
            className="field-input"
            aria-label="Valor da entrada"
            placeholder="Valor (R$)"
            inputMode="decimal"
            required
            value={value.valor}
            onChange={e => setValue({ ...value, valor: e.target.value })}
          />
        </div>
        <div>
          <select
            className="field-select"
            aria-label="Tipo da entrada"
            value={value.tipo}
            onChange={e => setValue({ ...value, tipo: e.target.value })}
          >
            {Object.entries(IN_TYPES).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}
          </select>
        </div>
        <button type="submit" className="btn-primary form-col-submit tactile">Adicionar</button>
      </div>

      <div className={`grid-accordion ${value.tipo === 'devem' ? 'is-open' : ''}`}>
        <div className="grid-accordion-inner">
          <div className="subpanel-box">
            <div className="subpanel-head">
              <span className="subpanel-title">
                <span className="pill-dot" style={{ background: '#b45309' }} aria-hidden="true" />
                Sistema de parcelas (Devedor)
              </span>
              <span className="subpanel-hint">Use 1 de 1 se for à vista</span>
            </div>
            <div className="grid-2">
              <label className="field-label">
                Parcela atual
                <input
                  className="field-input"
                  aria-label="Parcela atual da entrada"
                  type="number"
                  min="1"
                  max="120"
                  value={value.parcelaAtual ?? 1}
                  onChange={e => setValue({ ...value, parcelaAtual: e.target.value })}
                />
              </label>
              <label className="field-label">
                Total de parcelas
                <input
                  className="field-input"
                  aria-label="Total de parcelas da entrada"
                  type="number"
                  min="1"
                  max="120"
                  value={value.parcelaTotal ?? 1}
                  onChange={e => setValue({ ...value, parcelaTotal: e.target.value })}
                />
              </label>
            </div>
            <p className="installment-live-hint">
              Informe o valor de cada parcela. As próximas serão criadas como entradas pendentes.
            </p>
          </div>
        </div>
      </div>
    </form>
  )
}

function ExpenseForm({ value, setValue, onAdd }) {
  return (
    <form className="create-form" onSubmit={onAdd}>
      <div className="form-main-grid">
        <div className="form-col-desc">
          <input
            className="field-input"
            aria-label="Descrição da saída"
            placeholder="Nome (ex.: Cartão Nubank, Aluguel)"
            required
            value={value.desc}
            onChange={e => setValue({ ...value, desc: e.target.value })}
          />
        </div>
        <div>
          <MoneyInput
            className="field-input"
            aria-label={value.tipo === 'cartao' ? 'Total desta fatura' : 'Valor da saída'}
            placeholder={value.tipo === 'cartao' ? 'Total desta fatura' : 'Valor (R$)'}
            inputMode="decimal"
            required
            value={value.valor}
            onChange={e => setValue({ ...value, valor: e.target.value })}
          />
        </div>
        <div>
          <select
            className="field-select"
            aria-label="Tipo da saída"
            value={value.tipo}
            onChange={e => setValue({ ...value, tipo: e.target.value, detalhes: e.target.value === 'cartao' ? value.detalhes : [] })}
          >
            {Object.entries(OUT_TYPES).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}
          </select>
        </div>
        <button type="submit" className="btn-primary form-col-submit tactile">Salvar saída</button>
      </div>

      {value.tipo === 'divida' && (
        <div className="subpanel-box" style={{ marginTop: '10px' }}>
          <div className="subpanel-head">
            <span className="subpanel-title">
              <span className="pill-dot" style={{ background: '#b3261e' }} aria-hidden="true" />
              Parcelas da dívida
            </span>
            <span className="subpanel-hint">De 1 a 120 parcelas</span>
          </div>
          <label className="field-label" style={{ maxWidth: '180px' }}>
            Total de parcelas
            <input
              className="field-input"
              aria-label="Número de parcelas"
              type="number"
              min="1"
              max="120"
              value={value.parcelas}
              onChange={e => setValue({ ...value, parcelas: e.target.value })}
            />
          </label>
        </div>
      )}

      {value.tipo === 'cartao' && (
        <div style={{ marginTop: '10px' }}>
          <CardDetails
            total={parseCurrency(value.valor)}
            details={value.detalhes}
            onChange={detalhes => setValue({ ...value, detalhes })}
          />
        </div>
      )}
    </form>
  )
}
