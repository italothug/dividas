import test from 'node:test'
import assert from 'node:assert/strict'
import { scheduleCard, scheduleExpense } from '../src/lib/planning.js'
import { editEntries, deleteEntries } from '../src/lib/operations.js'
import { validateLedgerState } from '../src/lib/ledger.js'

function multiMonthLedger(months = ['2026-01', '2026-02', '2026-03', '2026-04']) {
  const dados = {}
  for (const month of months) dados[month] = { entradas: [], saidas: [] }
  return { mesesLista: [...months], mesAtual: months[0], dados }
}

test('card purchase added in earlier month connects to existing cards in following months within coverage', () => {
  const state = multiMonthLedger(['2026-01', '2026-02', '2026-03', '2026-04'])
  state.dados['2026-01'].saidas.push({ id: 'card-jan', desc: 'Nubank', tipo: 'cartao', paga: false, valor: 100, parcelaAtual: 1, parcelaTotal: 1, detalhes: [] })
  state.dados['2026-02'].saidas.push({ id: 'card-feb', desc: 'Nubank', tipo: 'cartao', paga: false, valor: 200, parcelaAtual: 1, parcelaTotal: 1, detalhes: [] })
  state.dados['2026-03'].saidas.push({ id: 'card-mar', desc: 'Nubank', tipo: 'cartao', paga: false, valor: 50, parcelaAtual: 1, parcelaTotal: 1, detalhes: [] })
  state.dados['2026-04'].saidas.push({ id: 'card-apr', desc: 'Nubank', tipo: 'cartao', paga: false, valor: 80, parcelaAtual: 1, parcelaTotal: 1, detalhes: [] })

  const previous = state.dados['2026-01'].saidas[0]
  const updated = {
    ...previous,
    valor: 250,
    detalhes: [{ id: 'buy-1', desc: 'Celular', valor: 150, parcelaAtual: 1, parcelaTotal: 3 }],
  }

  const next = scheduleCard(state, '2026-01', updated, previous)
  const febCards = next.dados['2026-02'].saidas.filter(s => s.tipo === 'cartao')
  const marCards = next.dados['2026-03'].saidas.filter(s => s.tipo === 'cartao')
  const aprCards = next.dados['2026-04'].saidas.filter(s => s.tipo === 'cartao')

  assert.equal(febCards.length, 1)
  assert.equal(marCards.length, 1)
  assert.equal(aprCards.length, 1)
  assert.equal(febCards[0].valor, 350)
  assert.equal(marCards[0].valor, 200)
  assert.equal(aprCards[0].valor, 80)
  assert.deepEqual(febCards[0].detalhes.map(d => [d.desc, d.parcelaAtual, d.parcelaTotal]), [['Celular', 2, 3]])
  assert.deepEqual(marCards[0].detalhes.map(d => [d.desc, d.parcelaAtual, d.parcelaTotal]), [['Celular', 3, 3]])
  assert.equal(aprCards[0].detalhes.length, 0)
  assert.equal(validateLedgerState(next).valid, true)
})

test('card purchase avoids duplicating an equivalent installment already present in a following month', () => {
  const state = multiMonthLedger(['2026-01', '2026-02', '2026-03'])
  state.dados['2026-02'].saidas.push({
    id: 'card-feb',
    desc: 'Nubank',
    tipo: 'cartao',
    paga: false,
    valor: 150,
    parcelaAtual: 1,
    parcelaTotal: 1,
    detalhes: [{ id: 'manual-feb', desc: 'Celular', valor: 150, parcelaAtual: 2, parcelaTotal: 3 }],
  })

  const next = scheduleCard(state, '2026-01', {
    id: 'card-jan',
    desc: 'Nubank',
    tipo: 'cartao',
    paga: false,
    valor: 150,
    detalhes: [{ id: 'buy-1', desc: 'Celular', valor: 150, parcelaAtual: 1, parcelaTotal: 3 }],
  })

  const febCard = next.dados['2026-02'].saidas[0]
  const marCard = next.dados['2026-03'].saidas[0]
  assert.equal(febCard.detalhes.length, 1)
  assert.equal(febCard.valor, 150)
  assert.deepEqual(marCard.detalhes.map(d => [d.desc, d.parcelaAtual, d.parcelaTotal]), [['Celular', 3, 3]])
  assert.equal(marCard.valor, 150)
  assert.equal(validateLedgerState(next).valid, true)
})

test('card purchase starting at installment > 1 propagates remaining installments across existing and new months', () => {
  const state = multiMonthLedger(['2026-01', '2026-02'])
  state.dados['2026-02'].saidas.push({ id: 'card-feb', desc: 'Visa', tipo: 'cartao', paga: false, valor: 100, parcelaAtual: 1, parcelaTotal: 1, detalhes: [] })

  const next = scheduleCard(state, '2026-01', {
    id: 'card-jan',
    desc: 'Visa',
    tipo: 'cartao',
    paga: false,
    valor: 200,
    detalhes: [{ id: 'sofa', desc: 'Sofá', valor: 200, parcelaAtual: 2, parcelaTotal: 5 }],
  })

  assert.deepEqual(next.mesesLista, ['2026-01', '2026-02', '2026-03', '2026-04'])
  assert.equal(next.dados['2026-02'].saidas[0].valor, 300)
  assert.equal(next.dados['2026-02'].saidas[0].detalhes[0].parcelaAtual, 3)
  assert.equal(next.dados['2026-03'].saidas[0].detalhes[0].parcelaAtual, 4)
  assert.equal(next.dados['2026-04'].saidas[0].detalhes[0].parcelaAtual, 5)
  assert.equal(validateLedgerState(next).valid, true)
})

test('debt installment added via scheduleExpense populates existing and missing months without duplicates', () => {
  const state = multiMonthLedger(['2026-01', '2026-02', '2026-03', '2026-04'])
  state.dados['2026-02'].saidas.push({
    id: 'existing-feb',
    desc: 'Empréstimo',
    tipo: 'divida',
    valor: 250,
    paga: true,
    parcelaAtual: 2,
    parcelaTotal: 3,
  })

  const next = scheduleExpense(state, '2026-01', {
    id: 'debt-1',
    desc: 'Empréstimo',
    tipo: 'divida',
    valor: 250,
    paga: false,
    parcelaAtual: 1,
    parcelaTotal: 3,
  })

  assert.equal(next.dados['2026-01'].saidas.length, 1)
  assert.equal(next.dados['2026-02'].saidas.length, 1)
  assert.equal(next.dados['2026-02'].saidas[0].paga, true)
  assert.equal(next.dados['2026-03'].saidas.length, 1)
  assert.equal(next.dados['2026-03'].saidas[0].parcelaAtual, 3)
  assert.equal(next.dados['2026-03'].saidas[0].paga, false)
  assert.equal(next.dados['2026-04'].saidas.length, 0)
  assert.equal(validateLedgerState(next).valid, true)
})

test('debt starting at installment > 1 creates remaining installments and supports future edit and removal', () => {
  const state = multiMonthLedger(['2026-01', '2026-02'])
  const scheduled = scheduleExpense(state, '2026-01', {
    id: 'debt-2',
    desc: 'Financiamento',
    tipo: 'divida',
    valor: 400,
    paga: false,
    parcelaAtual: 2,
    parcelaTotal: 5,
  })

  assert.deepEqual(scheduled.mesesLista, ['2026-01', '2026-02', '2026-03', '2026-04'])
  assert.deepEqual(
    scheduled.mesesLista.map(m => scheduled.dados[m].saidas[0].parcelaAtual),
    [2, 3, 4, 5],
  )

  const janItem = scheduled.dados['2026-01'].saidas[0]
  const edited = editEntries(scheduled, '2026-01', 'saidas', janItem, { ...janItem, valor: 450 }, 'future')
  assert.deepEqual(
    edited.mesesLista.map(m => edited.dados[m].saidas[0].valor),
    [450, 450, 450, 450],
  )

  const removed = deleteEntries(edited, '2026-02', 'saidas', edited.dados['2026-02'].saidas[0], 'future').state
  assert.equal(removed.dados['2026-01'].saidas.length, 1)
  assert.equal(removed.dados['2026-02'].saidas.length, 0)
  assert.equal(removed.dados['2026-03'].saidas.length, 0)
  assert.equal(removed.dados['2026-04'].saidas.length, 0)
  assert.equal(validateLedgerState(removed).valid, true)
})

test('regression: editing Out/26 card with Notebook 5/6 to add aaa 1/3 updates Nov/26 (Notebook 6/6 + aaa 2/3) and creates Dez/26 (aaa 3/3)', () => {
  const state = multiMonthLedger(['2026-10', '2026-11'])
  state.dados['2026-10'].saidas.push({
    id: 'card-out',
    origemId: 'card-root',
    desc: 'Cartão de crédito',
    tipo: 'cartao',
    paga: false,
    valor: 500,
    parcelaAtual: 1,
    parcelaTotal: 1,
    detalhes: [{ id: 'note-5', origemId: 'note-root', automatic: true, desc: 'Notebook', valor: 500, parcelaAtual: 5, parcelaTotal: 6 }],
  })
  state.dados['2026-11'].saidas.push({
    id: 'card-nov',
    origemId: 'card-root',
    desc: 'Cartão de crédito',
    tipo: 'cartao',
    paga: false,
    valor: 500,
    parcelaAtual: 1,
    parcelaTotal: 1,
    detalhes: [{ id: 'note-6', origemId: 'note-root', automatic: true, desc: 'Notebook', valor: 500, parcelaAtual: 6, parcelaTotal: 6 }],
  })

  const previous = state.dados['2026-10'].saidas[0]
  const edited = {
    ...previous,
    valor: 512,
    detalhes: [
      ...previous.detalhes,
      { id: 'aaa-1', desc: 'aaa', valor: 12, parcelaAtual: 1, parcelaTotal: 3 },
    ],
  }

  const next = scheduleCard(state, '2026-10', edited, previous)
  const octCard = next.dados['2026-10'].saidas[0]
  const novCard = next.dados['2026-11'].saidas[0]
  const decCard = next.dados['2026-12'].saidas[0]

  assert.equal(octCard.valor, 512)
  assert.deepEqual(octCard.detalhes.map(d => [d.desc, d.parcelaAtual, d.parcelaTotal, d.valor]), [
    ['Notebook', 5, 6, 500],
    ['aaa', 1, 3, 12],
  ])
  assert.equal(novCard.valor, 512)
  assert.deepEqual(novCard.detalhes.map(d => [d.desc, d.parcelaAtual, d.parcelaTotal, d.valor]), [
    ['Notebook', 6, 6, 500],
    ['aaa', 2, 3, 12],
  ])
  assert.equal(decCard.valor, 12)
  assert.deepEqual(decCard.detalhes.map(d => [d.desc, d.parcelaAtual, d.parcelaTotal, d.valor]), [
    ['aaa', 3, 3, 12],
  ])
  assert.equal(validateLedgerState(next).valid, true)
})

