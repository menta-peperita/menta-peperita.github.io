import { db } from './store'
import { r2, num, quotaTerzi } from './logic/calcoli'

export const CHECKLIST_DEFAULT = ['Tovaglia ed espositori', 'Fondo cassa in contanti', 'QR Satispay stampato', 'Biglietti con Instagram', 'Catalogo stampato', 'Sacchetti']

export function checklistDi(e) {
  try { const v = JSON.parse(e.checklist || '[]'); if (Array.isArray(v)) return v } catch {}
  return []
}

export function checklistNuova() {
  let base = CHECKLIST_DEFAULT
  try { const v = JSON.parse(db.Impostazioni.checklist_mercatino || 'null'); if (Array.isArray(v) && v.length) base = v } catch {}
  return JSON.stringify(base.map((t) => ({ t, ok: false })))
}

export function riepilogoEvento(id) {
  const ordini = db.Ordini.filter((o) => o.evento_id === id && o.stato !== 'annullato')
  const ids = new Set(ordini.map((o) => o.id))
  const inc = db.Movimenti.filter((m) => m.tipo === 'INCASSO' && (m.evento_id === id || ids.has(m.ordine_id)))
  const terziMap = {}
  inc.forEach((m) => { if (m.ordine_id) for (const [u, q] of Object.entries(quotaTerzi(m.importo, m.ordine_id, db))) terziMap[u] = (terziMap[u] || 0) + q })
  const terzi = Object.entries(terziMap).map(([utente, importo]) => ({ utente, importo: r2(importo) }))
  const incassiTot = r2(inc.reduce((t, m) => t + Number(m.importo || 0), 0))
  const incassi = r2(incassiTot - terzi.reduce((t, x) => t + x.importo, 0))
  const spese = r2(db.Spese.filter((s) => s.evento_id === id).reduce((t, s) => t + (num(s.costo) || 0), 0))
  const righe = db.RigheOrdine.filter((r) => ids.has(r.ordine_id))
  const pezzi = righe.reduce((t, r) => t + Number(r.quantita || 0), 0)
  const nomi = {}; db.Prodotti.forEach((p) => { nomi[p.id] = p.nome })
  const perMap = {}
  righe.forEach((r) => {
    const nome = nomi[r.prodotto_id] || r.descrizione || 'Senza nome'
    const row = perMap[nome] || (perMap[nome] = { nome, pezzi: 0, incasso: 0 })
    row.pezzi += Number(r.quantita || 0)
    row.incasso += Number(r.quantita || 0) * Number(r.prezzo_unitario || 0)
  })
  const perProdotto = Object.values(perMap).map((x) => ({ ...x, incasso: r2(x.incasso) })).sort((a, b) => b.pezzi - a.pezzi)
  return { vendite: ordini.length, pezzi, incassi, incassiTot, terzi, spese, risultato: r2(incassi - spese), perProdotto }
}
