<script setup>
import { ref, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { db, pronto, azione, nomeUtente } from '../store'
import { me } from '../session'
import { euro, num, r2, costoProdotto } from '../logic/calcoli'
import { riepilogoEvento } from '../eventi'
import { notify } from '../toast'
import Seg from '../components/Seg.vue'
import Sheet from '../components/Sheet.vue'
import Icona from '../components/Icona.vue'
import VenditeEvento from '../components/VenditeEvento.vue'

const route = useRoute()
const router = useRouter()
const id = route.params.id
const e = computed(() => db.Eventi.find((x) => x.id === id))
// Riga carrello: { key, prodotto_id, nome, prezzo, costo, proprietario, q }
const carrello = ref({})
const metodo = ref('contanti')
const incassatoDa = ref(me.value?.id || 'cassa')
const consegnato = ref(false)
const invio = ref(false)
const libera = ref({ aperto: false, nome: '', prezzo: '', proprietario: '' })
const persone = computed(() => db.Utenti.map((u) => ({ value: u.id, label: u.nome })))
const dove = computed(() => [{ value: 'cassa', label: 'Cassa' }, ...persone.value])
const prodotti = computed(() => db.Prodotti.filter((p) => (p.attivo === true || p.attivo === 'TRUE') && num(p.prezzo) != null))
const senzaPrezzo = computed(() => db.Prodotti.filter((p) => (p.attivo === true || p.attivo === 'TRUE') && num(p.prezzo) == null).length)
const righe = computed(() => Object.values(carrello.value))
const totale = computed(() => r2(righe.value.reduce((t, x) => t + x.q * x.prezzo, 0)))
const quoteTerzi = computed(() => {
  const o = {}
  righe.value.forEach((x) => { if (x.proprietario) o[x.proprietario] = r2((o[x.proprietario] || 0) + x.q * x.prezzo) })
  return Object.entries(o)
})
const quotaMP = computed(() => r2(totale.value - quoteTerzi.value.reduce((t, [, v]) => t + v, 0)))
const r = computed(() => riepilogoEvento(id))

function piu(p) {
  const k = p.id
  const x = carrello.value[k]
  carrello.value = { ...carrello.value, [k]: x ? { ...x, q: x.q + 1 } : { key: k, prodotto_id: p.id, nome: p.nome, prezzo: num(p.prezzo), costo: costoProdotto(p.id, db).costo, proprietario: p.proprietario || '', q: 1 } }
}
function meno(x) {
  const c = { ...carrello.value }
  if (x.q > 1) c[x.key] = { ...x, q: x.q - 1 }; else delete c[x.key]
  carrello.value = c
}
function togli(x) { const c = { ...carrello.value }; delete c[x.key]; carrello.value = c }
function svuota() { carrello.value = {}; consegnato.value = false }
function aggiungiLibera() {
  const prezzo = num(String(libera.value.prezzo).replace(',', '.'))
  if (!libera.value.nome.trim() || prezzo == null || prezzo < 0) return
  const key = 'x' + Date.now()
  carrello.value = { ...carrello.value, [key]: { key, prodotto_id: '', nome: libera.value.nome.trim(), prezzo, costo: null, proprietario: libera.value.proprietario, q: 1 } }
  libera.value = { aperto: false, nome: '', prezzo: '', proprietario: '' }
}
async function registra() {
  if (!righe.value.length || invio.value) return
  invio.value = true
  try {
    const out = await azione('banco.vendita', {
      evento_id: id, metodo: metodo.value, incassato_da: incassatoDa.value, consegnato: consegnato.value && quoteTerzi.value.length > 0,
      righe: righe.value.map((x) => ({ prodotto_id: x.prodotto_id, descrizione: x.prodotto_id ? '' : x.nome, quantita: x.q, prezzo_unitario: x.prezzo, costo_unitario: x.costo, proprietario: x.proprietario }))
    })
    svuota()
    notify('Vendita ' + out.numero + ' da ' + euro(out.totale) + ' registrata')
  } catch (x) { notify(x.message, 'err') } finally { invio.value = false }
}
</script>

<template>
  <section class="banco">
    <div class="head-row">
      <button class="icon-btn" aria-label="Indietro" @click="router.push('/mercatini/' + id)"><Icona nome="indietro" /></button>
      <h1 class="title grow">Cassa veloce</h1>
    </div>
    <p class="muted">{{ e?.nome }} &middot; {{ r.vendite }} vendite &middot; {{ euro(r.incassi) }}</p>
    <div v-if="!pronto" class="col"><div class="skeleton" style="height: 200px"></div></div>
    <template v-else>
      <p v-if="senzaPrezzo" class="muted hint">{{ senzaPrezzo }} prodotti senza prezzo non compaiono: impostalo in Prodotti.</p>
      <div class="tiles">
        <button v-for="p in prodotti" :key="p.id" class="tile tap" :class="{ on: carrello[p.id] }" @click="piu(p)">
          <strong>{{ p.nome }}</strong>
          <small v-if="p.proprietario" class="muted">di {{ nomeUtente(p.proprietario) }}</small>
          <span class="head-row"><span class="pos">{{ euro(p.prezzo) }}</span><Transition name="pop" mode="out-in"><span v-if="carrello[p.id]" :key="carrello[p.id].q" class="badge ok">&times; {{ carrello[p.id].q }}</span></Transition></span>
        </button>
        <button class="tile tap" @click="libera.aperto = true"><strong>Altra voce</strong><small class="muted">Prodotto non in lista o di altri</small><span class="pos">+</span></button>
      </div>
      <div class="card banco-tot">
        <TransitionGroup name="list" tag="div" class="col sm">
          <div v-for="x in righe" :key="x.key" class="head-row">
            <span>{{ x.q }} &times; {{ x.nome }}<small v-if="x.proprietario" class="muted"> (di {{ nomeUtente(x.proprietario) }})</small></span>
            <span class="row">
              <button class="icon-btn" :aria-label="'Togli un ' + x.nome" @click="meno(x)">&minus;</button>
              <button class="icon-btn" :aria-label="'Togli tutti ' + x.nome" @click="togli(x)"><Icona nome="chiudi" :size="18" /></button>
            </span>
          </div>
        </TransitionGroup>
        <div class="tot"><span>{{ righe.length ? 'Totale' : 'Tocca i prodotti venduti' }}</span><strong class="huge">{{ euro(totale) }}</strong></div>
        <button v-if="righe.length" class="btn ghost" @click="svuota">Svuota</button>
        <Seg v-model="metodo" :opzioni="[{ value: 'contanti', label: 'Contanti' }, { value: 'satispay', label: 'Satispay' }, { value: 'carta', label: 'Carta' }]" />
        <label class="field"><span>Incassato da (chi tiene i soldi)</span>
          <select v-model="incassatoDa"><option v-for="o in dove" :key="o.value" :value="o.value">{{ o.label }}</option></select>
        </label>
        <small v-if="incassatoDa !== 'cassa' && righe.length" class="muted">Non va in cassa: resta a {{ nomeUtente(incassatoDa) }} finch&eacute; non versa.</small>
        <template v-if="quoteTerzi.length">
          <small class="muted">Per Menta Peperita {{ euro(quotaMP) }} &middot; {{ quoteTerzi.map(([u, v]) => euro(v) + ' a ' + nomeUtente(u)).join(' \u00b7 ') }}</small>
          <label class="check"><input v-model="consegnato" type="checkbox"> Gi&agrave; consegnato a chi &egrave; di chi</label>
        </template>
        <button class="btn full big-btn" :disabled="!righe.length || invio" @click="registra">{{ invio ? 'Registro\u2026' : 'Registra vendita' }}</button>
      </div>

      <VenditeEvento :evento-id="id" />
    </template>

    <Sheet :open="libera.aperto" titolo="Altra voce" @close="libera.aperto = false">
      <label class="field"><span>Cosa</span><input v-model="libera.nome" type="text" placeholder="Es. Collana"></label>
      <label class="field"><span>Prezzo &euro;</span><input v-model="libera.prezzo" type="text" inputmode="decimal"></label>
      <label class="field"><span>Di chi &egrave;</span>
        <select v-model="libera.proprietario"><option value="">Menta Peperita</option><option v-for="o in persone" :key="o.value" :value="o.value">{{ o.label }}</option></select>
      </label>
      <button class="btn full" :disabled="!libera.nome.trim() || !libera.prezzo" @click="aggiungiLibera">Aggiungi</button>
    </Sheet>
  </section>
</template>
