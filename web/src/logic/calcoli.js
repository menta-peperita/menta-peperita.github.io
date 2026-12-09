// Calcoli puri (nessun Vue, nessuna rete): testati con node --test.
export const r2 = (n) => Math.round(Number(n) * 100) / 100
export const num = (v) => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v))
export const euro = (n) => (n == null ? '\u2014' : '\u20ac ' + Number(n).toLocaleString('it-IT', { minimumFractionDigits: 0, maximumFractionDigits: 2 }))
export const oggi = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
export const fmtData = (d) => (d ? String(d).slice(8, 10) + '/' + String(d).slice(5, 7) : '')

export function costoProdotto(pid, db) {
  const righe = db.ProdottiMateriali.filter((pm) => pm.prodotto_id === pid)
  let costo = 0
  let completo = righe.length > 0
  for (const pm of righe) {
    const c = num(db.Materiali.find((m) => m.id === pm.materiale_id)?.costo_unitario)
    if (c == null) completo = false
    else costo += c * Number(pm.quantita || 0)
  }
  return { costo: r2(costo), completo }
}

export function margineProdotto(p, db) {
  const prezzo = num(p.prezzo)
  const { costo, completo } = costoProdotto(p.id, db)
  return { prezzo, costo, completo, margine: prezzo == null ? null : r2(prezzo - costo) }
}

export const righeDi = (oid, db) => db.RigheOrdine.filter((r) => r.ordine_id === oid)

export function totaleRighe(righe) {
  let totale = 0
  let definito = true
  for (const r of righe) {
    const p = num(r.prezzo_unitario)
    if (p == null) definito = false
    else totale += p * Number(r.quantita || 0)
  }
  return { totale: r2(totale), definito }
}

export function riepilogoOrdine(o, db) {
  const righe = righeDi(o.id, db)
  const somma = totaleRighe(righe)
  const tf = num(o.totale_finale)
  const totale = tf != null ? tf : somma.totale
  const definito = tf != null ? true : somma.definito
  const incassato = r2(db.Movimenti.filter((m) => m.ordine_id === o.id && m.tipo === 'INCASSO').reduce((s, m) => s + Number(m.importo || 0), 0))
  const residuo = Math.max(0, r2(totale - incassato))
  let pagamento
  if (!definito && totale === 0) pagamento = incassato > 0 ? 'acconto' : 'da_definire'
  else if (residuo <= 0.009) pagamento = 'pagato'
  else if (incassato > 0) pagamento = 'acconto'
  else pagamento = 'da_incassare'
  return { righe, totale, definito, incassato, residuo, pagamento, sommaRighe: somma.totale, totaleFinale: tf != null }
}

/** Valore delle righe di un ordine intestate a terzi: { idProprietario: importo }. */
export function valoreTerzi(ordineId, db) {
  const out = {}
  for (const r of righeDi(ordineId, db)) {
    if (!r.proprietario) continue
    out[r.proprietario] = (out[r.proprietario] || 0) + (num(r.prezzo_unitario) || 0) * Number(r.quantita || 0)
  }
  return out
}

/** Quota di un incasso che spetta a terzi, in proporzione al valore delle righe. */
export function quotaTerzi(importo, ordineId, db) {
  const tot = totaleRighe(righeDi(ordineId, db)).totale
  const out = {}
  if (!tot) return out
  for (const [id, v] of Object.entries(valoreTerzi(ordineId, db))) out[id] = (Number(importo) * v) / tot
  return out
}

/**
 * Cassa comune e conti per persona. utente_id 'cassa' = soldi entrati direttamente in cassa.
 * Le vendite di terzi (righe con proprietario) non sono di Menta Peperita: restano un debito
 * (terzi[].dovuto = venduto - consegnato) e sono tolte da `cassa`; `cassaFisica` e' il contante reale.
 */
export function calcolaCassa(db) {
  const persone = {}
  const terzi = {}
  const P = (id) => (persone[id] ||= { id, inMano: 0, credito: 0 })
  const T = (id) => (terzi[id] ||= { id, venduto: 0, consegnato: 0 })
  let cassa = 0
  for (const m of db.Movimenti) {
    const imp = Number(m.importo || 0)
    if (m.tipo === 'INCASSO') {
      if (m.utente_id === 'cassa') cassa += imp; else P(m.utente_id).inMano += imp
      if (m.ordine_id) for (const [id, q] of Object.entries(quotaTerzi(imp, m.ordine_id, db))) T(id).venduto += q
    }
    else if (m.tipo === 'VERSAMENTO') { cassa += imp; P(m.utente_id).inMano -= imp }
    else if (m.tipo === 'RIMBORSO') { cassa -= imp; P(m.utente_id).credito -= imp }
    else if (m.tipo === 'PRELIEVO') cassa -= imp
    else if (m.tipo === 'CONSEGNA') {
      if (m.utente_id === 'cassa') cassa -= imp; else P(m.utente_id).inMano -= imp
      if (m.terzo) T(m.terzo).consegnato += imp
    }
  }
  for (const s of db.Spese) {
    const c = Number(s.costo || 0)
    if (s.pagato_da === 'cassa') cassa -= c
    else if (s.pagato_da) P(s.pagato_da).credito += c
  }
  const elenco = Object.values(terzi).map((t) => ({ id: t.id, venduto: r2(t.venduto), consegnato: r2(t.consegnato), dovuto: r2(t.venduto - t.consegnato) }))
  return {
    cassaFisica: r2(cassa),
    cassa: r2(cassa - elenco.reduce((s, t) => s + t.dovuto, 0)),
    terzi: elenco.filter((t) => t.venduto || t.consegnato),
    persone: Object.values(persone).map((p) => ({ ...p, inMano: r2(p.inMano), credito: r2(p.credito) })).filter((p) => p.inMano || p.credito)
  }
}

/** Quanto materiale serve per gli ordini non ancora pronti. */
export function fabbisogno(materialeId, db) {
  const aperti = new Set(db.Ordini.filter((o) => o.stato === 'lavorazione').map((o) => o.id))
  let tot = 0
  for (const r of db.RigheOrdine) {
    if (!aperti.has(r.ordine_id)) continue
    const pm = db.ProdottiMateriali.find((x) => x.prodotto_id === r.prodotto_id && x.materiale_id === materialeId)
    if (pm) tot += Number(pm.quantita || 0) * Number(r.quantita || 0)
  }
  return r2(tot)
}

export function statistiche(db, da, a) {
  const inP = (d) => (!da || d >= da) && (!a || d <= a)
  const ordini = db.Ordini.filter((o) => o.stato !== 'annullato' && inP(o.data))
  const pezzi = {}
  const canali = {}
  let venduto = 0
  let costiMateriali = 0
  for (const o of ordini) {
    const c = o.canale || 'Altro'
    canali[c] = (canali[c] || 0) + 1
    let vOrdine = 0
    for (const r of righeDi(o.id, db)) {
      const nome = db.Prodotti.find((p) => p.id === r.prodotto_id)?.nome || r.descrizione || 'Altro'
      const q = Number(r.quantita || 0)
      pezzi[nome] = (pezzi[nome] || 0) + q
      vOrdine += (num(r.prezzo_unitario) || 0) * q
      costiMateriali += (num(r.costo_unitario) || 0) * q
    }
    const vTerzi = Object.values(valoreTerzi(o.id, db)).reduce((s, v) => s + v, 0)
    venduto += (num(o.totale_finale) ?? vOrdine) - vTerzi
  }
  // Solo la parte di Menta Peperita: la quota dei terzi non e' un incasso nostro
  const incassato = db.Movimenti.filter((m) => m.tipo === 'INCASSO' && inP(m.data))
    .reduce((s, m) => s + Number(m.importo || 0) - (m.ordine_id ? Object.values(quotaTerzi(m.importo, m.ordine_id, db)).reduce((a, b) => a + b, 0) : 0), 0)
  const spese = db.Spese.filter((s) => inP(s.data)).reduce((t, s) => t + Number(s.costo || 0), 0)
  const daIncassare = db.Ordini.filter((o) => o.stato !== 'annullato').reduce((t, o) => t + riepilogoOrdine(o, db).residuo, 0)
  const ord = (o) => Object.entries(o).sort((x, y) => y[1] - x[1]).map(([nome, n]) => ({ nome, n }))
  return {
    ordini: ordini.length, venduto: r2(venduto), incassato: r2(incassato), spese: r2(spese),
    utile: r2(incassato - spese), daIncassare: r2(daIncassare), margineMateriali: r2(venduto - costiMateriali),
    pezzi: ord(pezzi), canali: ord(canali)
  }
}

/** Conti per persona in forma leggibile: netto da versare (>0) o da ricevere (<0) e le voci aperte. */
export function contiPersone(db) {
  const { persone } = calcolaCassa(db)
  return persone.map((p) => ({
    ...p,
    netto: r2(p.inMano - p.credito),
    speseAperte: db.Spese.filter((s) => s.pagato_da === p.id && s.stato_rimborso === 'da_rimborsare')
  })).sort((a, b) => Math.abs(b.netto) - Math.abs(a.netto))
}

/** quote: { idUtente: percentuale }. Arrotonda e assegna i centesimi residui al primo. */
export function divisioneUtili(utile, quote) {
  const ids = Object.keys(quote).filter((k) => Number(quote[k]) > 0)
  const totPerc = ids.reduce((s, k) => s + Number(quote[k]), 0)
  if (!ids.length || !totPerc || utile <= 0) return ids.map((id) => ({ id, importo: 0 }))
  const out = ids.map((id) => ({ id, importo: Math.floor((utile * Number(quote[id])) / totPerc * 100) / 100 }))
  out[0].importo = r2(out[0].importo + (utile - out.reduce((s, x) => s + x.importo, 0)))
  return out
}

export function telefonoWa(t) {
  let d = String(t || '').replace(/[^\d+]/g, '')
  if (d.startsWith('+')) d = d.slice(1)
  else if (d.startsWith('00')) d = d.slice(2)
  else if (/^3\d{8,9}$/.test(d)) d = '39' + d
  return d
}

export const MODELLI = {
  ricevuto: 'Ciao {nome}! Abbiamo ricevuto il tuo ordine {numero}: {prodotti}.{consegna_frase} Grazie!',
  pronto: 'Ciao {nome}! Il tuo ordine {numero} \u00e8 pronto: {prodotti}.{residuo_frase}',
  pagamento: 'Ciao {nome}! Ti ricordiamo il saldo di {residuo} per l\u2019ordine {numero}. Grazie mille!'
}

export function testoMessaggio(tipo, v, modelli = {}) {
  return (modelli[tipo] || MODELLI[tipo]).replace(/\{(\w+)\}/g, (_, k) => (v[k] == null ? '' : String(v[k])))
}

/** Minuti per pezzo misurati sugli ordini con un solo prodotto e il tempo indicato. */
export function tempoMisurato(pid, db) {
  let minuti = 0
  let pezzi = 0
  let ordini = 0
  for (const o of db.Ordini) {
    const t = num(o.tempo_min)
    if (!t || o.stato === 'annullato') continue
    const righe = db.RigheOrdine.filter((r) => r.ordine_id === o.id)
    if (!righe.length || righe.some((r) => r.prodotto_id !== pid)) continue
    const q = righe.reduce((s, r) => s + Number(r.quantita || 0), 0)
    if (!q) continue
    minuti += t
    pezzi += q
    ordini++
  }
  return ordini ? { perPezzo: r2(minuti / pezzi), ordini } : { perPezzo: null, ordini: 0 }
}

/** Costi per prodotto: materiali, tempo, margine, guadagno all'ora e vendite del periodo. */
export function costiProdotti(db, da, a, costoOrario) {
  const orario = num(costoOrario)
  const inP = (d) => (!da || d >= da) && (!a || d <= a)
  const ordiniP = new Set(db.Ordini.filter((o) => o.stato !== 'annullato' && inP(o.data)).map((o) => o.id))
  // Con un totale finale (sconto/arrotondamento) i prezzi delle righe si scalano in proporzione
  const fattore = {}
  for (const o of db.Ordini) {
    const tf = num(o.totale_finale)
    if (tf == null) continue
    const s = totaleRighe(righeDi(o.id, db)).totale
    if (s > 0) fattore[o.id] = tf / s
  }
  return db.Prodotti.map((p) => {
    const { prezzo, costo, completo, margine } = margineProdotto(p, db)
    const misura = tempoMisurato(p.id, db)
    const stimato = num(p.tempo_min)
    const minuti = misura.perPezzo ?? stimato
    const costoTempo = orario != null && minuti != null ? r2((orario * minuti) / 60) : null
    const costoPieno = costoTempo != null ? r2(costo + costoTempo) : null
    let venduti = 0
    let margineTotale = 0
    for (const r of db.RigheOrdine) {
      if (r.prodotto_id !== p.id || !ordiniP.has(r.ordine_id)) continue
      const q = Number(r.quantita || 0)
      venduti += q
      const pu = num(r.prezzo_unitario)
      const cu = num(r.costo_unitario) ?? costo
      if (pu != null) margineTotale += (pu * (fattore[r.ordine_id] ?? 1) - cu) * q
    }
    return {
      id: p.id, nome: p.nome, attivo: p.attivo === true || p.attivo === 'TRUE',
      prezzo, costo, completo, margine,
      marginePerc: prezzo ? Math.round((margine / prezzo) * 100) : null,
      minuti, fonteTempo: misura.perPezzo != null ? 'misurato' : stimato != null ? 'stimato' : '', misure: misura.ordini, guadagnoOra: margine != null && minuti ? r2(margine / (minuti / 60)) : null,
      costoPieno, sottoCosto: prezzo != null && costoPieno != null && prezzo < costoPieno,
      venduti, margineTotale: r2(margineTotale)
    }
  }).sort((x, y) => (y.guadagnoOra ?? -1e9) - (x.guadagnoOra ?? -1e9) || y.venduti - x.venduti)
}
