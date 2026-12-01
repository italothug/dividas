export const cents = value => Math.round(value * 100)
export const monthOf = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
export function addMonths(key, count = 1) {
  const [year, month] = key.split('-').map(Number)
  return monthOf(new Date(year, month - 1 + count, 1))
}
const validMonth = value => /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
const normDesc = value => String(value || '').trim().toLowerCase()
const isCanceled = (state, kind, origin, month) =>
  (state.cancellations || []).some(c => c.kind === kind && c.origin === origin && month >= c.from && month <= c.to)

function findMatchingCard(saidas, origin, desc) {
  return saidas.find(s => s.tipo === 'cartao' && (s.origemId || s.id) === origin)
    || saidas.find(s => s.tipo === 'cartao' && normDesc(s.desc) === normDesc(desc))
}

function hasEquivalentDetail(details = [], candidate) {
  const candidateOrigin = candidate.origemId || candidate.id
  return details.some(d =>
    (d.origemId || d.id) === candidateOrigin
    || (normDesc(d.desc) === normDesc(candidate.desc)
      && (d.parcelaAtual || 1) === (candidate.parcelaAtual || 1)
      && (d.parcelaTotal || 1) === (candidate.parcelaTotal || 1))
  )
}

function hasEquivalentEntry(entries = [], candidate, nextInstallment) {
  const candidateOrigin = candidate.origemId || candidate.id
  return entries.some(entry => {
    if ((entry.origemId || entry.id) === candidateOrigin) return true
    if (entry.adiada || entry.tipo !== candidate.tipo || normDesc(entry.desc) !== normDesc(candidate.desc)) return false
    if (candidate.tipo === 'fixa') return true
    return (entry.parcelaAtual || 1) === nextInstallment && (entry.parcelaTotal || 1) === (candidate.parcelaTotal || 1)
  })
}

export function validInstallments(item) {
  const current = item.parcelaAtual ?? 1
  const total = item.parcelaTotal ?? 1
  return Number.isInteger(current) && Number.isInteger(total) && current >= 1 && total >= current && total <= 120
}

// Shared by manual month creation and both automatic schedules.
export function ensureMonths(state, from, through, makeId = () => crypto.randomUUID()) {
  const dados = { ...state.dados }
  for (let month = addMonths(from); month <= through; month = addMonths(month)) {
    const previous = dados[addMonths(month, -1)] || { entradas: [], saidas: [] }
    const existing = dados[month] || { entradas: [], saidas: [] }
    // Only reconstruct missing months: existing invoices may have local edits
    // or intentionally removed purchases that must not be generated again.
    const cards = dados[month] ? [] : previous.saidas.flatMap(card => {
      if (card.tipo !== 'cartao') return []
      const origin = card.origemId || card.id
      if ((state.cancellations || []).some(c => c.kind === 'saidas' && c.origin === origin && month >= c.from && month <= c.to)) return []
      const details = (card.detalhes || []).filter(d => validInstallments(d) && d.parcelaTotal > (d.parcelaAtual || 1)).map(d => ({
        ...d, id: makeId(), origemId: d.origemId || d.id, automatic: true, parcelaAtual: (d.parcelaAtual || 1) + 1,
      }))
      if (!details.length) return []
      return [{ id: makeId(), origemId: origin, desc: card.desc, tipo: 'cartao', paga: false,
        valor: details.reduce((sum, d) => sum + cents(d.valor), 0) / 100,
        parcelaAtual: 1, parcelaTotal: 1, detalhes: details }]
    })
    const carry = (kind, eligible) => {
      return previous[kind]
        .filter(i => eligible(i)
          && !hasEquivalentEntry(existing[kind], i, i.tipo === 'fixa' ? 1 : (i.parcelaAtual || 1) + 1)
          && !isCanceled(state, kind, i.origemId || i.id, month))
        .map(i => ({
          ...i, id: makeId(), origemId: i.origemId || i.id,
          ...(kind === 'saidas' ? { paga: false } : { recebida: false }),
          ...(i.tipo === 'fixa' ? {} : { parcelaAtual: (i.parcelaAtual || 1) + 1 }),
        }))
    }
    dados[month] = { ...existing,
      saidas: [...existing.saidas, ...carry('saidas', i => !cards.some(card => card.origemId === (i.origemId || i.id)) && (i.tipo === 'fixa' || i.parcelaTotal > (i.parcelaAtual || 1))), ...cards],
      entradas: [...existing.entradas, ...carry('entradas', i => i.tipo === 'devem' && !i.adiada && i.parcelaTotal > (i.parcelaAtual || 1))],
    }
  }
  return { ...state, dados, mesesLista: [...new Set([...state.mesesLista, ...Object.keys(dados)])].sort() }
}

export function scheduleIncome(state, key, item) {
  if (!validInstallments(item)) throw new Error('Informe parcelas entre 1 e 120; a atual não pode superar o total.')
  const next = { ...state, dados: { ...state.dados, [key]: { ...state.dados[key], entradas: [...state.dados[key].entradas, item] } } }
  return ensureMonths(next, key, addMonths(key, (item.parcelaTotal || 1) - (item.parcelaAtual || 1)))
}

export function scheduleExpense(state, key, item, makeId = () => crypto.randomUUID()) {
  if (!validInstallments(item)) throw new Error('Informe parcelas entre 1 e 120; a atual não pode superar o total.')
  const origin = item.origemId || item.id
  const source = { ...item, origemId: origin }
  const dados = { ...state.dados, [key]: { ...state.dados[key], saidas: [...state.dados[key].saidas, source] } }
  const next = { ...state, dados }
  if (source.tipo === 'divida') {
    const start = source.parcelaAtual || 1
    const total = source.parcelaTotal || 1
    const remaining = total - start
    for (let offset = 1; offset <= remaining; offset++) {
      const month = addMonths(key, offset)
      if (isCanceled(state, 'saidas', origin, month) || !dados[month]) continue
      if (hasEquivalentEntry(dados[month].saidas, source, start + offset)) continue
      dados[month] = {
        ...dados[month],
        saidas: [...dados[month].saidas, { ...source, id: makeId(), origemId: origin, paga: false, parcelaAtual: start + offset }],
      }
    }
    return ensureMonths(next, key, addMonths(key, remaining), makeId)
  }
  if (source.tipo === 'fixa') {
    return ensureMonths(next, key, next.mesesLista.at(-1), makeId)
  }
  return next
}

// Rebuild only unpaid future occurrences of this card's structured purchases.
// Paid invoices are immutable here, and unrelated purchases are preserved.
export function scheduleCard(state, key, card, previous = null, makeId = () => crypto.randomUUID()) {
  card = { ...card, detalhes: card.detalhes || [] }
  if (!card.detalhes.every(validInstallments)) throw new Error('Use parcelas entre 1 e 120; a atual não pode superar o total.')
  const origin = card.origemId || card.id
  const details = card.detalhes.map(d => ({ ...d, origemId: d.origemId || d.id }))
  const source = { ...card, origemId: origin, detalhes: details, parcelaAtual: 1, parcelaTotal: 1 }
  const dados = { ...state.dados, [key]: { ...state.dados[key] } }
  const ids = new Set([...(previous?.detalhes || []), ...details].map(d => d.origemId || d.id))
  for (const month of state.mesesLista.filter(m => m > key)) {
    const target = findMatchingCard(dados[month].saidas, origin, card.desc)
    if (!target || target.paga) continue
    dados[month] = { ...dados[month], saidas: dados[month].saidas.flatMap(row => {
      if (row.id !== target.id) return [row]
      const removed = (row.detalhes || []).filter(d => d.automatic && ids.has(d.origemId || d.id))
      if (!removed.length) return [row]
      const remaining = row.detalhes.filter(d => !removed.includes(d))
      const remainingTotal = remaining.reduce((sum, d) => sum + cents(d.valor), 0)
      const value = cents(row.valor) - removed.reduce((sum, d) => sum + cents(d.valor), 0)
      return value <= 0 && !remaining.length ? [] : [{ ...row, valor: Math.max(1, remainingTotal, value) / 100, detalhes: remaining }]
    }) }
  }
  dados[key].saidas = previous
    ? dados[key].saidas.map(row => row.id === previous.id ? source : row)
    : [...dados[key].saidas, source]
  for (const detail of details) {
    for (let offset = 1; offset <= (detail.parcelaTotal || 1) - (detail.parcelaAtual || 1); offset++) {
      const month = addMonths(key, offset)
      const existing = dados[month] || { entradas: [], saidas: [] }
      const row = findMatchingCard(existing.saidas, origin, card.desc)
      if (row ? (row.paga || isCanceled(state, 'saidas', row.origemId || row.id, month)) : isCanceled(state, 'saidas', origin, month)) continue
      const nextDetail = { ...detail, id: makeId(), automatic: true, parcelaAtual: (detail.parcelaAtual || 1) + offset }
      if (row && hasEquivalentDetail(row.detalhes, nextDetail)) continue
      const nextRow = row
        ? { ...row, valor: (cents(row.valor) + cents(detail.valor)) / 100, detalhes: [...(row.detalhes || []), nextDetail] }
        : { id: makeId(), origemId: origin, desc: card.desc, tipo: 'cartao', paga: false, valor: detail.valor, parcelaAtual: 1, parcelaTotal: 1, detalhes: [nextDetail] }
      dados[month] = { ...existing, saidas: row ? existing.saidas.map(s => s.id === row.id ? nextRow : s) : [...existing.saidas, nextRow] }
    }
  }
  const next = { ...state, dados, mesesLista: [...new Set([...state.mesesLista, ...Object.keys(dados)])].sort() }
  return ensureMonths(next, key, next.mesesLista.at(-1), makeId)
}

export function validateDebtor(debt) {
  if (debt?.paymentMode !== undefined && !['fixed', 'flexible'].includes(debt.paymentMode)) return false
  if (!debt?.id || typeof debt.name !== 'string' || !debt.name.trim() || !Number.isFinite(debt.principal) || debt.principal <= 0 || debt.principal > 1e9 || !Number.isFinite(debt.rate) || debt.rate < 0 || debt.rate > 100 || (debt.paymentMode !== 'flexible' && (!Number.isFinite(debt.installment) || debt.installment <= 0 || debt.installment > 1e9)) || !validMonth(debt.startMonth) || debt.startMonth < '2000-01' || debt.startMonth > '2100-12' || !Number.isInteger(debt.dueDay) || debt.dueDay < 1 || debt.dueDay > 31 || !Array.isArray(debt.payments)) return false
  const ids = new Set()
  return debt.payments.every(p => {
    if (!p?.id || ids.has(p.id) || !/^\d{4}-\d{2}-\d{2}$/.test(p.date) || !Number.isFinite(Date.parse(p.date)) || new Date(p.date).toISOString().slice(0, 10) !== p.date || p.date < '2000-01-01' || p.date > '2100-12-31' || !Number.isFinite(p.amount) || p.amount <= 0 || p.amount > 1e9) return false
    ids.add(p.id)
    return true
  })
}

// Monthly competence model: interest once at the opening of each cycle,
// including the first. No daily proration, fines, or implied cash receipts.
export function debtStatement(debt, through = monthOf()) {
  if (!validateDebtor(debt) || !validMonth(through)) throw new Error('Dados do devedor inválidos.')
  let balance = cents(debt.principal)
  let totalPaid = 0
  let totalInterest = 0
  const rows = []
  const flexible = debt.paymentMode === 'flexible'
  const end = through
  const scheduled = debt.startMonth > through
  let month = [debt.startMonth, ...debt.payments.map(p => p.date.slice(0, 7))].sort()[0]
  for (let i = 0; month <= end && i < 1212; i++, month = addMonths(month)) {
    const opening = balance
    const advancePayment = month < debt.startMonth
    const interest = advancePayment ? 0 : Math.round(opening * debt.rate / 100)
    const paid = debt.payments.filter(p => p.date.slice(0, 7) === month).reduce((sum, p) => sum + cents(p.amount), 0)
    if (paid > opening + interest) throw new Error(`O pagamento em ${month} ultrapassa o saldo disponível.`)
    const expected = flexible || advancePayment ? null : Math.min(cents(debt.installment), opening + interest)
    balance = opening + interest - paid
    if (!Number.isSafeInteger(balance) || balance > 1e14) throw new Error('O saldo excede o limite de cálculo. Revise a taxa e a data inicial.')
    totalPaid += paid
    totalInterest += interest
    const [y, m] = month.split('-').map(Number)
    const dueDate = `${month}-${String(Math.min(debt.dueDay, new Date(y, m, 0).getDate())).padStart(2, '0')}`
    rows.push({ month, dueDate, opening: opening / 100, interest: interest / 100, expected: expected === null ? null : expected / 100, paid: paid / 100, balance: balance / 100, status: balance === 0 ? 'Quitado' : advancePayment ? (paid > 0 ? 'Antecipado' : 'Antes da cobrança') : flexible ? (paid > 0 ? 'Recebido' : 'Sem pagamento') : paid >= expected ? 'Pago' : paid > 0 ? 'Parcial' : 'Pendente' })
  }
  const nextInterest = Math.round(balance * debt.rate / 100)
  const nextPayment = flexible ? null : Math.min(cents(debt.installment), balance + nextInterest) / 100
  let projected = balance
  let monthsLeft = 0
  let projectedInterest = 0
  while (!flexible && projected > 0 && monthsLeft < 600) {
    const interest = Math.round(projected * debt.rate / 100)
    if (cents(debt.installment) <= interest) { monthsLeft = null; break }
    projectedInterest += interest
    projected = Math.max(0, projected + interest - cents(debt.installment))
    monthsLeft++
  }
  if (projected > 0) monthsLeft = null
  return { rows, scheduled, balance: balance / 100, totalPaid: totalPaid / 100, totalInterest: totalInterest / 100, nextMonth: scheduled ? debt.startMonth : addMonths(end), nextPayment, nextInterest: nextInterest / 100, monthsLeft, projectedInterest: monthsLeft === null ? null : projectedInterest / 100 }
}
