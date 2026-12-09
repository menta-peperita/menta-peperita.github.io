<script setup>
import { computed } from 'vue'
import { db, azione, nomeUtente } from '../store'
import { euro, r2 } from '../logic/calcoli'
import { notify } from '../toast'

const props = defineProps({ eventoId: String })
// Una riga per ogni vendita al banco registrata, la piu' recente in alto
const vendite = computed(() => db.Ordini.filter((o) => o.evento_id === props.eventoId && o.stato !== 'annullato').sort((a, b) => String(b.id).localeCompare(String(a.id), 'en', { numeric: true })).map((o) => {
  const righe = db.RigheOrdine.filter((x) => x.ordine_id === o.id)
  return {
    o, righe,
    tot: r2(righe.reduce((t, x) => t + Number(x.quantita || 0) * Number(x.prezzo_unitario || 0), 0)),
    mov: db.Movimenti.find((m) => m.ordine_id === o.id && m.tipo === 'INCASSO'),
    banco: o.note === 'Vendita al banco'
  }
}))
const nomeRiga = (x) => db.Prodotti.find((p) => p.id === x.prodotto_id)?.nome || x.descrizione || 'Senza nome'

async function annulla(v) {
  if (!confirm('Annullare la vendita ' + v.o.numero + ' da ' + euro(v.tot) + '? Sparisce anche l’incasso.')) return
  try { await azione('banco.annulla', { id: v.o.id }); notify('Vendita ' + v.o.numero + ' annullata') } catch (x) { notify(x.message, 'err') }
}
</script>

<template>
  <div v-if="vendite.length">
    <h2 class="h2">Vendite registrate &middot; {{ vendite.length }}</h2>
    <TransitionGroup name="list" tag="ul" class="list">
      <li v-for="v in vendite" :key="v.o.id" class="card">
        <div class="head-row">
          <strong>{{ v.o.numero }} &middot; {{ euro(v.tot) }}</strong>
          <button v-if="v.banco" class="btn ghost danger" @click="annulla(v)">Annulla</button>
        </div>
        <small class="muted">{{ v.mov ? nomeUtente(v.mov.utente_id) + ' · ' + v.mov.metodo : 'nessun incasso' }}</small>
        <div v-for="x in v.righe" :key="x.id"><small>{{ x.quantita }} &times; {{ nomeRiga(x) }} &middot; {{ euro(x.prezzo_unitario) }}<span v-if="x.proprietario" class="muted"> (di {{ nomeUtente(x.proprietario) }})</span></small></div>
      </li>
    </TransitionGroup>
  </div>
</template>
