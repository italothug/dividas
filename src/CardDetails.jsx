import MoneyInput from './MoneyInput'
import React, { useState } from 'react'
import { parseCurrency, cardDetailSummary } from './lib/ledger'
import { validInstallments } from './lib/planning'

const blank = () => ({ desc: '', valor: '', parcelaAtual: 1, parcelaTotal: 1 })
const money = value => Number(value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export default function CardDetails({ details = [], total, onChange }) {
  const [draft, setDraft] = useState(blank)
  const [error, setError] = useState('')
  const summary = cardDetailSummary(total || 0, details)

  function add() {
    const next = {
      ...draft,
      id: draft.id || crypto.randomUUID(),
      desc: draft.desc.trim(),
      valor: parseCurrency(draft.valor),
      parcelaAtual: Number(draft.parcelaAtual),
      parcelaTotal: Number(draft.parcelaTotal)
    }
    if (!next.desc || !Number.isFinite(next.valor) || next.valor <= 0 || !validInstallments(next)) {
      setError('Informe descrição, valor positivo e parcelas entre 1 e 120 (atual ≤ total).')
      return
    }
    onChange(draft.id ? details.map(d => d.id === draft.id ? next : d) : [...details, next])
    setDraft(blank())
    setError('')
  }

  function edit(detail) {
    const match = detail.desc.match(/\s+(\d+)\/(\d+)\s*$/)
    setDraft({
      ...detail,
      desc: match && !detail.parcelaTotal ? detail.desc.slice(0, match.index) : detail.desc,
      parcelaAtual: detail.parcelaAtual || Number(match?.[1]) || 1,
      parcelaTotal: detail.parcelaTotal || Number(match?.[2]) || 1
    })
    setError(match && !detail.parcelaTotal ? 'Parcelas identificadas na descrição. Confira os números e clique em Aplicar subitem.' : '')
  }

  return (
    <div className="subpanel-box">
      <div className="subpanel-head">
        <span className="subpanel-title">
          <span className="pill-dot" style={{ background: '#b02a6b' }} aria-hidden="true" />
          Compras do cartão
        </span>
        <span className="subpanel-hint">Valor de uma parcela · 1 de 1 à vista</span>
      </div>

      {details.length > 0 && (
        <div className="sub-preview-box">
          {details.map(d => (
            <div className="sub-preview-row" key={d.id}>
              <span>
                {d.desc}
                {d.parcelaTotal > 1 && ` · ${d.parcelaAtual}/${d.parcelaTotal}`}
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <strong>{money(d.valor)}</strong>
                <button
                  type="button"
                  className="btn-surface is-sm tactile"
                  aria-label={`Editar compra ${d.desc}`}
                  onClick={() => edit(d)}
                >
                  Editar
                </button>
                <button
                  type="button"
                  className="btn-icon is-danger tactile"
                  aria-label={`Remover compra ${d.desc}`}
                  onClick={() => {
                    onChange(details.filter(item => item.id !== d.id))
                    if (draft.id === d.id) setDraft(blank())
                  }}
                >
                  ×
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="sub-builder-card">
        <div className="sub-builder-grid">
          <label className="field-label sub-builder-name">
            Subdescrição
            <input
              className="field-input"
              value={draft.desc}
              maxLength={200}
              placeholder="Ex.: máquina"
              onChange={e => setDraft({ ...draft, desc: e.target.value })}
            />
          </label>
          <label className="field-label sub-builder-val">
            Valor da parcela (R$)
            <MoneyInput
              className="field-input"
              inputMode="decimal"
              value={draft.valor}
              onChange={e => setDraft({ ...draft, valor: e.target.value })}
            />
          </label>
          <label className="field-label">
            Atual
            <input
              className="field-input"
              type="number"
              min="1"
              max="120"
              value={draft.parcelaAtual}
              onChange={e => setDraft({ ...draft, parcelaAtual: e.target.value })}
            />
          </label>
          <label className="field-label">
            Total
            <input
              className="field-input"
              type="number"
              min="1"
              max="120"
              value={draft.parcelaTotal}
              onChange={e => setDraft({ ...draft, parcelaTotal: e.target.value })}
            />
          </label>
        </div>

        <div className="sub-builder-foot">
          <span className={summary.exceeds ? 'form-error-msg' : 'subpanel-hint'}>
            Detalhado: {money(summary.detailed)} · Restante: {money(Math.max(0, summary.remaining))}
            {summary.exceeds && ' — excede o total da fatura'}
          </span>
          <div style={{ display: 'flex', gap: '8px' }}>
            {draft.id && (
              <button type="button" className="btn-surface is-sm tactile" onClick={() => setDraft(blank())}>
                Cancelar
              </button>
            )}
            <button type="button" className="btn-surface is-sm is-accent tactile" onClick={add}>
              {draft.id ? 'Aplicar subitem' : '+ Incluir compra'}
            </button>
          </div>
        </div>
        {error && <p className="form-error-msg" role="alert">{error}</p>}
      </div>
    </div>
  )
}
