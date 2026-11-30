import MoneyInput from './MoneyInput'
import React, { useState } from 'react'
import { debtStatement, monthOf, validateDebtor } from './lib/planning'
import { parseCurrency } from './lib/ledger'

const money = n => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const today = () => {
  const d = new Date()
  return `${monthOf(d)}-${String(d.getDate()).padStart(2, '0')}`
}
const blank = () => ({
  name: '',
  contact: '',
  notes: '',
  principal: '',
  rate: '0',
  paymentMode: 'fixed',
  installment: '',
  startMonth: monthOf(),
  dueDay: '10'
})

export default function Debtors({ debts, onChange, notify }) {
  const [selected, setSelected] = useState(null)
  const [form, setForm] = useState(null)
  const [payment, setPayment] = useState({ amount: '', date: today(), note: '' })
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(null)

  const debt = debts.find(d => d.id === selected) || debts[0]
  let statement
  let calculationError = ''
  try {
    if (debt) statement = debtStatement(debt)
  } catch (e) {
    calculationError = e.message
  }

  const summaries = debts.map(d => {
    try {
      const st = debtStatement(d)
      return { debt: d, statement: st }
    } catch {
      return { debt: d, statement: null }
    }
  })

  const totalOpen = summaries.reduce((acc, s) => acc + (s.statement ? s.statement.balance : Number(s.debt.principal || 0)), 0)
  const totalPaid = summaries.reduce((acc, s) => acc + (s.statement ? s.statement.totalPaid : 0), 0)
  const totalPrincipal = summaries.reduce((acc, s) => acc + Number(s.debt.principal || 0), 0)
  const openCount = summaries.filter(s => (s.statement ? s.statement.balance : Number(s.debt.principal || 0)) > 0).length

  function saveDebt(event) {
    event.preventDefault()
    const next = {
      ...form,
      id: form.id || crypto.randomUUID(),
      name: form.name.trim(),
      principal: parseCurrency(form.principal),
      rate: parseCurrency(form.rate),
      paymentMode: form.paymentMode || 'fixed',
      installment: form.paymentMode === 'flexible' ? null : parseCurrency(form.installment),
      dueDay: Number(form.dueDay),
      payments: form.payments || []
    }
    if (!validateDebtor(next)) {
      setError('Confira os valores, a taxa (0 a 100% ao mês), a data inicial e o dia de vencimento.')
      return
    }
    try {
      debtStatement(next)
    } catch (e) {
      setError(e.message)
      return
    }
    if (!onChange(form.id ? debts.map(d => d.id === form.id ? next : d) : [...debts, next])) return
    setSelected(next.id)
    setForm(null)
    setError('')
    notify('Devedor salvo.')
  }

  function addPayment(event) {
    event.preventDefault()
    const amount = parseCurrency(payment.amount)
    if (!Number.isFinite(amount) || amount <= 0 || !payment.date || payment.date > today()) {
      setError('Informe um valor positivo e uma data que não esteja no futuro.')
      return
    }
    const next = { ...debt, payments: [...debt.payments, { ...payment, amount, id: crypto.randomUUID() }] }
    try {
      debtStatement(next)
    } catch (e) {
      setError(e.message)
      return
    }
    if (!onChange(debts.map(d => d.id === next.id ? next : d))) return
    setPayment({ amount: '', date: today(), note: '' })
    setError('')
    notify('Pagamento registrado. Saldo e previsão recalculados.')
  }

  function removeConfirmed() {
    if (confirm.kind === 'debt') {
      if (!onChange(debts.filter(d => d.id !== debt.id))) return
      setSelected(null)
    } else {
      const next = { ...debt, payments: debt.payments.filter(p => p.id !== confirm.id) }
      try {
        debtStatement(next)
      } catch (e) {
        setError(e.message)
        setConfirm(null)
        return
      }
      if (!onChange(debts.map(d => d.id === debt.id ? next : d))) return
    }
    setConfirm(null)
    notify('Registro removido.')
  }

  return (
    <div className="debtors-inner" id="devedores">
      <div className="page-head">
        <div>
          <h2 className="page-title">Devedores</h2>
          <p className="page-desc">Acompanhe acordos, recebimentos e o saldo de cada pessoa.</p>
        </div>
        <button
          type="button"
          className="btn-primary tactile"
          onClick={() => { setForm(blank()); setError('') }}
        >
          + Novo acordo
        </button>
      </div>

      <details className="debt-rules-box">
        <summary>Como os cálculos funcionam</summary>
        <p>Juros mensais sobre o saldo que ficou do mês anterior, aplicados uma vez por mês, inclusive no primeiro mês informado. Pagamentos são descontados no mês da data registrada. Juros não pagos entram no saldo do mês seguinte (juros compostos). Pagamentos anteriores ao primeiro mês de cobrança reduzem o principal sem juros. Não há multa nem cálculo proporcional por dia.</p>
        <p>No modo parcelado, a parcela combinada é fixa e a última é limitada ao saldo restante. No modo pagamentos livres, registre qualquer valor recebido; os próximos juros incidem sobre o saldo que sobrou, sem parcela ou prazo de quitação obrigatório. Antes do primeiro mês de cobrança, não há juros acumulados. A previsão começa no próximo mês, supondo todos os pagamentos em dia. Registre somente valores realmente recebidos. Estes pagamentos não criam entradas automaticamente no Caderno de contas, para evitar duplicidade.</p>
      </details>

      {form && (
        <form className="debtor-form-grid" onSubmit={saveDebt}>
          <label className="field-label debtor-col-full">
            Nome do devedor
            <input className="field-input" required maxLength={120} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
          </label>
          <label className="field-label debtor-col-full">
            Contato (opcional)
            <input className="field-input" maxLength={200} value={form.contact} onChange={e => setForm({ ...form, contact: e.target.value })} />
          </label>
          <label className="field-label">
            Valor inicial da dívida (R$)
            <MoneyInput className="field-input" required inputMode="decimal" value={form.principal} onChange={e => setForm({ ...form, principal: e.target.value })} />
          </label>
          <label className="field-label">
            Juros mensais (%)
            <input className="field-input" required inputMode="decimal" value={form.rate} onChange={e => setForm({ ...form, rate: e.target.value })} />
          </label>
          <label className="field-label">
            Forma de pagamento
            <select className="field-select" value={form.paymentMode || 'fixed'} onChange={e => setForm({ ...form, paymentMode: e.target.value })}>
              <option value="fixed">Parcelado — valor mensal combinado</option>
              <option value="flexible">Pagamentos livres — sem parcela fixa</option>
            </select>
          </label>
          {form.paymentMode !== 'flexible' && (
            <label className="field-label">
              Parcela combinada (R$)
              <MoneyInput className="field-input" required inputMode="decimal" value={form.installment} onChange={e => setForm({ ...form, installment: e.target.value })} />
            </label>
          )}
          <label className="field-label">
            Mês inicial de cobrança
            <select className="field-select" aria-label="Mês inicial de cobrança" value={form.startMonth.slice(5)} onChange={e => setForm({ ...form, startMonth: form.startMonth.slice(0, 4) + '-' + e.target.value })}>
              {['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'].map((name, index) => (
                <option key={name} value={String(index + 1).padStart(2, '0')}>{name}</option>
              ))}
            </select>
          </label>
          <label className="field-label">
            Ano inicial de cobrança
            <select className="field-select" aria-label="Ano inicial de cobrança" value={form.startMonth.slice(0, 4)} onChange={e => setForm({ ...form, startMonth: e.target.value + form.startMonth.slice(4) })}>
              {Array.from({ length: 101 }, (_, i) => 2000 + i).map(y => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </label>
          <label className="field-label">
            Dia de vencimento
            <input className="field-input" required type="number" min="1" max="31" value={form.dueDay} onChange={e => setForm({ ...form, dueDay: e.target.value })} />
          </label>
          <label className="field-label debtor-col-full">
            Observações
            <input className="field-input" maxLength={1000} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} />
          </label>
          {form.id && <p className="subpanel-hint debtor-col-full">Alterar o acordo recalcula todo o histórico. Pagamentos já registrados serão preservados.</p>}
          <div className="debtor-form-actions">
            <button type="submit" className="btn-primary tactile">Salvar devedor</button>
            <button type="button" className="btn-surface tactile" style={{ height: '36px' }} onClick={() => { setForm(null); setError('') }}>Cancelar</button>
          </div>
        </form>
      )}

      {error && <p className="form-error-msg" style={{ marginBottom: '12px' }} role="alert">{error}</p>}

      <section className="summary-shell" style={{ marginBottom: '18px' }} aria-label="Resumo de devedores">
        <div className="summary-grid">
          <div className="kpi-card kpi-card-hero">
            <div>
              <div className="kpi-top">
                <span className="kpi-label">Saldo pendente</span>
                <span className="kpi-status-dot" style={{ background: openCount > 0 ? '#b45309' : 'var(--in)' }} aria-hidden="true" />
              </div>
              <div className="kpi-value">{money(totalOpen)}</div>
            </div>
            <div className="kpi-sub">
              <span className="kpi-sub-label">Acordos em aberto</span>
              <span className="kpi-sub-val">{openCount}</span>
            </div>
          </div>

          <div className="kpi-card">
            <div>
              <div className="kpi-top"><span className="kpi-label">Total recebido</span></div>
              <div className="kpi-value is-in">{money(totalPaid)}</div>
            </div>
            <div className="kpi-sub">
              <span className="kpi-sub-label">Total em acordos</span>
              <span className="kpi-sub-val">{money(totalPrincipal)}</span>
            </div>
          </div>

          <div className="kpi-card kpi-card-split">
            <div>
              <div className="kpi-top"><span className="kpi-label">Pessoas ativas</span></div>
              <div className="kpi-value">{debts.length}</div>
            </div>
            <div className="kpi-sub">
              <span className="kpi-sub-label">Selecionado</span>
              <span className="kpi-sub-val">{debt ? debt.name : '—'}</span>
            </div>
          </div>
        </div>
      </section>

      {!debts.length ? (
        <div className="debtors-list-card">
          <p className="empty-state"><strong>Ninguém na lista ainda.</strong> Adicione quem te deve, com valor, juros e forma de pagamento. O site monta a tabela mês a mês e mostra o saldo de cada pessoa.</p>
        </div>
      ) : (
        <>
          <div className="debtors-list-card">
            <div className="debtors-table-head" aria-hidden="true">
              <span>Devedor</span>
              <span>Acordo e juros</span>
              <span className="col-right debtor-hide-md">Inicial</span>
              <span className="col-right debtor-hide-md">Recebido</span>
              <span className="col-right">Em aberto</span>
              <span>Próx. parcela</span>
              <span className="col-right">Ação</span>
            </div>
            <div>
              {summaries.map(({ debt: d, statement: st }) => {
                const isSelected = debt && d.id === debt.id
                const openVal = st ? st.balance : Number(d.principal || 0)
                return (
                  <div
                    key={d.id}
                    className={`debtor-row ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => {
                      setSelected(d.id)
                      setForm(null)
                      setConfirm(null)
                      setError('')
                      setPayment({ amount: '', date: today(), note: '' })
                    }}
                    style={{ cursor: 'pointer' }}
                  >
                    <div className="debtor-name-cell">
                      <span className="debtor-name">{d.name}</span>
                      <span className="debtor-sub-meta">{d.contact || `Vencimento dia ${d.dueDay}`}</span>
                    </div>
                    <div className="debtor-detail-cell">
                      <span>{d.paymentMode === 'flexible' ? 'Pagamentos livres' : `Parcela ${money(d.installment)}`}</span>
                      <span className="debtor-sub-meta">{d.rate}% ao mês · desde {d.startMonth}</span>
                    </div>
                    <div className="debtor-val-cell debtor-hide-md debtor-hide-sm">{money(d.principal)}</div>
                    <div className="debtor-val-cell debtor-val-paid debtor-hide-md debtor-hide-sm">{money(st ? st.totalPaid : 0)}</div>
                    <div className="debtor-val-cell debtor-open-cell">
                      <span className={`debtor-val-open ${openVal <= 0 ? 'is-zero' : ''}`}>{money(openVal)}</span>
                    </div>
                    <div className="debtor-next-cell debtor-hide-sm">
                      {st ? (st.nextPayment === null ? 'Valor livre' : money(st.nextPayment)) : '—'}
                    </div>
                    <div className="debtor-action-cell">
                      <button
                        type="button"
                        className="btn-surface is-sm tactile"
                        onClick={e => {
                          e.stopPropagation()
                          setSelected(d.id)
                        }}
                      >
                        {isSelected ? 'Aberto' : 'Detalhes'}
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {debt && (
            <div className="debtor-detail-panel">
              <div className="debtor-detail-head">
                <div>
                  <h3>{debt.name}</h3>
                  <p>{debt.contact || 'Sem contato informado'} · {debt.rate}% ao mês · vencimento dia {debt.dueDay}</p>
                  {debt.notes && <p>{debt.notes}</p>}
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button type="button" className="btn-surface tactile" onClick={() => { setForm({ ...debt }); setError('') }}>
                    Editar acordo
                  </button>
                  <button type="button" className="btn-surface tactile" style={{ color: 'var(--out)' }} onClick={() => setConfirm({ kind: 'debt' })}>
                    Excluir devedor
                  </button>
                </div>
              </div>

              {confirm && (
                <div className="app-banner is-danger" role="alert">
                  <span>{confirm.kind === 'debt' ? 'Excluir este devedor e todo o histórico de pagamentos?' : 'Remover este pagamento e recalcular os meses seguintes?'}</span>
                  <div className="app-banner-actions">
                    <button type="button" className="btn-primary tactile" style={{ background: 'var(--out)' }} onClick={removeConfirmed}>Confirmar exclusão</button>
                    <button type="button" className="btn-surface tactile" onClick={() => setConfirm(null)}>Cancelar</button>
                  </div>
                </div>
              )}

              {calculationError && <p className="form-error-msg" role="alert">{calculationError} Edite o acordo para revisar os valores.</p>}

              {statement && (
                <>
                  <div className="summary-grid">
                    <div className="kpi-card">
                      <div className="kpi-top"><span className="kpi-label">Saldo em aberto</span></div>
                      <div className="kpi-value is-out">{money(statement.balance)}</div>
                      <div className="kpi-sub"><span className="kpi-sub-label">Dívida inicial</span><span className="kpi-sub-val">{money(debt.principal)}</span></div>
                    </div>
                    <div className="kpi-card">
                      <div className="kpi-top"><span className="kpi-label">Total recebido</span></div>
                      <div className="kpi-value is-in">{money(statement.totalPaid)}</div>
                      <div className="kpi-sub"><span className="kpi-sub-label">Juros acumulados</span><span className="kpi-sub-val">{money(statement.totalInterest)}</span></div>
                    </div>
                    <div className="kpi-card">
                      <div className="kpi-top"><span className="kpi-label">Parcela · {statement.nextMonth}</span></div>
                      <div className="kpi-value">{statement.nextPayment === null ? 'Valor livre' : money(statement.nextPayment)}</div>
                      <div className="kpi-sub">
                        <span className="kpi-sub-label">Prazo estimado</span>
                        <span className="kpi-sub-val">
                          {debt.paymentMode === 'flexible' ? 'Sem prazo fixo' : statement.monthsLeft === null ? 'Sem quitação' : `${statement.monthsLeft} mês(es)`}
                        </span>
                      </div>
                    </div>
                  </div>

                  <p className="page-desc">
                    Juros previstos em {statement.nextMonth}: {money(statement.nextInterest)}.{' '}
                    {statement.projectedInterest !== null && `Juros futuros estimados até quitar: ${money(statement.projectedInterest)}. `}
                    {debt.paymentMode !== 'flexible' && statement.monthsLeft === null && 'A parcela não reduz a dívida ou o prazo supera 600 meses. Reveja o acordo.'}
                  </p>
                  {statement.scheduled && (
                    <p className="page-desc">Cobrança programada para {debt.startMonth}. Os juros começarão nesse mês, sobre o saldo restante.</p>
                  )}

                  <form className="debtor-form-grid" style={{ marginBottom: 0 }} onSubmit={addPayment}>
                    <label className="field-label">
                      Data do pagamento
                      <input className="field-input" required type="date" min="2000-01-01" max={today()} value={payment.date} onChange={e => setPayment({ ...payment, date: e.target.value })} />
                    </label>
                    <label className="field-label">
                      Valor pago (R$)
                      <MoneyInput className="field-input" required inputMode="decimal" value={payment.amount} onChange={e => setPayment({ ...payment, amount: e.target.value })} />
                    </label>
                    <label className="field-label debtor-col-full">
                      Observação (opcional)
                      <input className="field-input" maxLength={500} value={payment.note} onChange={e => setPayment({ ...payment, note: e.target.value })} />
                    </label>
                    <div className="debtor-form-actions">
                      <button type="submit" className="btn-primary tactile">Registrar pagamento</button>
                    </div>
                  </form>

                  <div>
                    <h4 style={{ margin: '0 0 8px', fontSize: '14px', fontWeight: 600 }}>Evolução mensal</h4>
                    <div className="debt-table-wrap" tabIndex="0" role="region" aria-label="Evolução mensal com rolagem horizontal">
                      <table>
                        <thead>
                          <tr>
                            <th>Vencimento</th>
                            <th>Saldo inicial</th>
                            <th>Juros</th>
                            <th>Parcela</th>
                            <th>Pago</th>
                            <th>Saldo final</th>
                            <th>Situação</th>
                          </tr>
                        </thead>
                        <tbody>
                          {statement.rows.map(r => (
                            <tr key={r.month}>
                              <td>{r.dueDate.split('-').reverse().join('/')}</td>
                              <td>{money(r.opening)}</td>
                              <td>{money(r.interest)}</td>
                              <td>{r.expected === null ? 'Livre' : money(r.expected)}</td>
                              <td style={{ color: 'var(--in)', fontWeight: 600 }}>{money(r.paid)}</td>
                              <td>{money(r.balance)}</td>
                              <td>
                                <span className={`pill ${r.status === 'Pago' || r.status === 'Quitado' ? 'cat-salario' : 'cat-devem'}`}>
                                  <span className="pill-dot" aria-hidden="true" />
                                  {r.status === 'Pendente' && r.dueDate < today() ? 'Atrasado' : r.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}

              <div>
                <h4 style={{ margin: '0 0 8px', fontSize: '14px', fontWeight: 600 }}>Pagamentos registrados</h4>
                {debt.payments.length === 0 ? (
                  <p className="page-desc">Nenhum recebimento registrado.</p>
                ) : (
                  <ul className="debt-payment-list">
                    {[...debt.payments].sort((a, b) => b.date.localeCompare(a.date)).map(p => (
                      <li key={p.id}>
                        <span>
                          {p.date.split('-').reverse().join('/')} · <strong>{money(p.amount)}</strong>
                          {p.note && ` — ${p.note}`}
                        </span>
                        <button type="button" className="btn-surface is-sm tactile" onClick={() => setConfirm({ kind: 'payment', id: p.id })}>
                          Remover
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
