/* =====================================================================
   VERSÃO 5: backups automáticos + restaurar, regra ao corrigir categoria,
   categorias pelo histórico na importação, conferência com o extrato
   ===================================================================== */

/* ---------- BACKUP ---------- */
const TAB_BKP = [['contas', 'contas'], ['categorias', 'categorias'], ['pessoas', 'pessoas'], ['grupos', 'grupos'], ['recorrentes', 'recorrentes'],
  ['transacoes', 'tx'], ['orcamentos', 'orcamentos'], ['metas', 'metas'], ['patrimonio', 'patrimonio'], ['patrimonio_valores', 'patValores'], ['regras', 'regras']];
const BKP_MAX_AUTO = 8, BKP_INTERVALO = 7; // guarda 8 cópias automáticas, uma por semana
function dadosBackup() {
  const d = { versao: 2, app: 'McDuck', exportado_em: new Date().toISOString(), prefs: S.user?.user_metadata?.prefs || null };
  TAB_BKP.forEach(([, k]) => d[k] = S[k] || []);
  return d;
}
function bkpDB() {
  return new Promise((ok, erro) => {
    const r = indexedDB.open('mcduck-backups', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('b', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error);
  });
}
async function bkpOp(modo, fn) {
  const db = await bkpDB();
  return new Promise((ok, erro) => {
    const tx = db.transaction('b', modo), r = fn(tx.objectStore('b'));
    tx.oncomplete = () => { ok(r?.result); db.close(); }; tx.onerror = () => { erro(tx.error); db.close(); };
  });
}
async function bkpLista() { const l = (await bkpOp('readonly', st => st.getAll())) || []; return l.filter(b => b.user === S.user?.id).sort((a, b) => b.id - a.id); }
async function salvarBackupLocal(auto, nota = '') {
  const dados = dadosBackup();
  await bkpOp('readwrite', st => st.put({ id: Date.now(), user: S.user?.id, quando: dados.exportado_em, auto, nota, n: dados.tx.length, dados }));
  if (auto) { const velhos = (await bkpLista()).filter(b => b.auto).slice(BKP_MAX_AUTO); if (velhos.length) await bkpOp('readwrite', st => velhos.forEach(b => st.delete(b.id))); }
}
async function backupAuto() {
  try {
    if (!S.user || !S.tx?.length || !window.indexedDB) return;
    const ult = (await bkpLista())[0];
    if (ult && diffDias(ult.quando.slice(0, 10), hoje()) < BKP_INTERVALO) return;
    await salvarBackupLocal(true);
  } catch (e) { console.warn('backup automático', e); }
}
async function blocoBackups() {
  const box = $('#bkp-lista'); if (!box) return;
  let l = [];
  try { l = await bkpLista(); } catch { box.innerHTML = '<div class="ajuste"><small class="sub">Este navegador não permite guardar cópias locais.</small></div>'; return; }
  const quando = b => { const d = new Date(b.quando); return `${dataBR(b.quando.slice(0, 10))} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  box.innerHTML = l.length ? l.map(b => `<div class="bkp-it"><span class="tile sm fixo" style="background:var(--card3)">${ic(b.auto ? 'recorrentes' : 'download', 15)}</span>
      <span class="cr"><b>${quando(b)}</b><small>${b.n} transações · ${b.auto ? 'automático' : esc(b.nota || 'manual')}</small></span>
      <button class="icobtn" data-a="bkpBaixar" data-id="${b.id}" title="Baixar arquivo">${ic('download', 16)}</button>
      <button class="btn mini" data-a="bkpRestaurar" data-id="${b.id}">Restaurar</button></div>`).join('')
    : '<div class="ajuste"><small class="sub">Nenhuma cópia guardada ainda neste aparelho.</small></div>';
}
const bkpPega = async id => (await bkpLista()).find(b => String(b.id) === String(id));
A.bkpAgora = async () => { try { await salvarBackupLocal(false, 'manual'); toast('Cópia guardada neste aparelho.'); blocoBackups(); } catch { toast('Não foi possível guardar a cópia.', true); } };
A.bkpBaixar = async el => { const b = await bkpPega(el.dataset.id); if (b) baixar(`mcduck-backup-${b.quando.slice(0, 10)}.json`, JSON.stringify(b.dados), 'application/json'); };
A.bkpRestaurar = async el => { const b = await bkpPega(el.dataset.id); if (b) restaurarBackup(b.dados); };
C.bkpArquivo = async el => {
  const f = el.files[0]; el.value = ''; if (!f) return;
  try { restaurarBackup(JSON.parse(await f.text())); } catch { toast('Arquivo de backup inválido.', true); }
};
A.backup = () => baixar(`mcduck-backup-${hoje()}.json`, JSON.stringify(dadosBackup()), 'application/json');

async function restaurarBackup(d) {
  if (!d || !Array.isArray(d.contas) || !Array.isArray(d.tx)) return toast('Arquivo de backup inválido.', true);
  const de = d.exportado_em ? dataBR(d.exportado_em.slice(0, 10)) : 'data desconhecida';
  const r = prompt(`Restaurar o backup de ${de}?\n\n${d.tx.length} transações · ${d.contas.length} contas · ${d.categorias?.length || 0} categorias\n\nTODOS os dados atuais serão apagados e trocados pelos do backup. Antes disso, uma cópia dos dados de agora fica guardada neste aparelho.\n\nDigite RESTAURAR para confirmar:`);
  if (r?.trim().toUpperCase() !== 'RESTAURAR') return;
  try { await salvarBackupLocal(false, 'antes de restaurar'); } catch { if (!confirm('Não consegui guardar uma cópia dos dados atuais. Continuar mesmo assim?')) return; }
  $('#conteudo').innerHTML = '<div class="carregando"><img src="logo.svg" alt=""><p>Restaurando o backup…</p></div>';
  try {
    for (const [t] of [...TAB_BKP].reverse()) await q(sb.from(t).delete().not('id', 'is', null));
    for (const [t, k] of TAB_BKP) {
      const regs = (d[k] || []).map(({ user_id, ...x }) => x);
      if (regs.length) await insLotes(t, regs);
    }
    await recarregar(); toast('Backup restaurado!');
  } catch (e) {
    console.error(e); await recarregar();
    toast('A restauração parou no meio. Os dados de antes estão em Ajustes › Backups (“antes de restaurar”).', true);
  }
}

/* ---------- TOAST com ação ---------- */
function toastAcao(msg, rotulo, fn) {
  const t = $('#toast'); t.innerHTML = `<span>${esc(msg)}</span><button type="button">${esc(rotulo)}</button>`; t.className = 'show acao';
  t.querySelector('button').onclick = () => { t.className = ''; fn(); };
  clearTimeout(_tt); _tt = setTimeout(() => t.className = '', 8000);
}

/* ---------- REGRA AO CORRIGIR A CATEGORIA ---------- */
// "IFOOD *RESTAURANTE 1234 (2/3)" -> "IFOOD *RESTAURANTE"
function termoSugerido(desc) {
  const base = semParcela(desc).trim();
  const pal = base.split(/\s+/).filter(w => w.length > 1 && !/\d/.test(w));
  return (pal.slice(0, 3).join(' ') || base).slice(0, 80);
}
function sugerirRegra(desc, catId) {
  const cat = S.mCat.get(catId); if (!cat || !desc) return;
  const r = aplicarRegra(desc); if (r && r.categoria_id === catId) return;
  toastAcao(`Categoria ${cat.nome} salva.`, r ? 'Atualizar regra' : 'Criar regra', () => modalRegraRapida(desc, catId, r));
}
function modalRegraRapida(desc, catId, existente) {
  const cat = S.mCat.get(catId), termo0 = existente?.termo || termoSugerido(desc);
  const parecidas = termo => { const n = norm(termo); return n.length < 2 ? [] : S.tx.filter(x => x.tipo === cat.tipo && x.categoria_id !== catId && norm(x.descricao).includes(n)); };
  modal({
    titulo: existente ? 'Atualizar regra' : 'Criar regra', salvar: 'Salvar regra',
    corpo: `<p class="sub" style="margin-top:0">Daqui pra frente, quando a descrição tiver este texto, a categoria vira <b>${icoHtml(cat.icone)} ${esc(cat.nome)}</b> — ao digitar e ao importar extratos.</p>
      <label>Se a descrição contém<input name="termo" required maxlength="80" value="${esc(termo0)}" data-i="regraTermo"></label>
      <label class="chk" id="rr-box"><input type="checkbox" name="aplicar" checked> <span id="rr-txt"></span></label>`,
    onOpen: f => {
      const at = () => { const n = parecidas(f.termo.value).length; $('#rr-box').classList.toggle('hidden', !n); $('#rr-txt').textContent = `Recategorizar também ${n} transação(ões) parecida(s) que estão em outra categoria`; };
      f.termo.addEventListener('input', at); at();
    },
    onSubmit: async f => {
      const termo = f.termo.value.trim(); if (!termo) return false;
      if (existente) await upd('regras', existente.id, { termo, categoria_id: catId }); else await ins('regras', { termo, categoria_id: catId });
      const ids = f.aplicar.checked ? parecidas(termo).map(x => x.id) : [];
      for (let i = 0; i < ids.length; i += 200) await updIn('transacoes', ids.slice(i, i + 200), { categoria_id: catId });
      toast(`Regra salva${ids.length ? ` e ${ids.length} transação(ões) recategorizada(s)` : ''}!`);
      await recarregar();
    }
  });
}

/* ---------- IMPORTAÇÃO: categoria pelo histórico ---------- */
function indiceHistorico() {
  const cont = new Map();
  S.tx.forEach(t => {
    if (!t.categoria_id || t.tipo === 'transferencia') return;
    const k = `${t.tipo}|${norm(termoSugerido(t.descricao))}`; if (k.length < 10) return;
    const m = cont.get(k) || new Map(); m.set(t.categoria_id, (m.get(t.categoria_id) || 0) + 1); cont.set(k, m);
  });
  const out = new Map();
  cont.forEach((m, k) => out.set(k, [...m].sort((a, b) => b[1] - a[1])[0][0]));
  return out;
}
const assinCSV = cab => `${cab.length}:${norm(cab.join('|'))}`.slice(0, 300);

/* ---------- CONFERIDO (bater com o extrato do banco) ---------- */
const temConferido = () => S.tx.some(t => 'conferido' in t);
const SQL_CONFERIDO = `alter table public.transacoes add column if not exists conferido boolean not null default false;
notify pgrst, 'reload schema';`;
function modalSQLConferido() {
  modal({
    titulo: 'Ativar a conferência',
    corpo: `<p class="sub" style="margin-top:0">Para marcar transações como conferidas, o banco precisa de uma coluna nova. É só uma vez e não apaga nada:</p>
      <ol class="sub" style="padding-left:1.1rem;line-height:1.7;font-size:.88rem;margin:.2rem 0 .8rem"><li>Abra o Supabase › <b>SQL Editor</b> › New query</li><li>Cole o código abaixo e clique em <b>Run</b></li><li>Volte aqui e recarregue a página</li></ol>
      <textarea id="sql-conf" rows="3" readonly style="font-family:ui-monospace,monospace;font-size:.8rem">${SQL_CONFERIDO}</textarea>`,
    extra: `<button type="button" class="btn pri" data-a="copiarSQLConf">${ic('copiar', 15)} Copiar código</button>`
  });
}
A.copiarSQLConf = async () => { try { await navigator.clipboard.writeText(SQL_CONFERIDO); toast('Copiado!'); } catch { $('#sql-conf').select(); } };
async function marcarConferido(ids, valor) {
  const { error } = await sb.from('transacoes').update({ conferido: valor }).in('id', ids);
  if (error) { if (/conferido/i.test(error.message || '')) modalSQLConferido(); else toast(msgErro(error), true); return false; }
  const set = new Set(ids); S.tx.forEach(t => { if (set.has(t.id)) t.conferido = valor; });
  return true;
}
A.txConf = async (el, e) => {
  e.stopPropagation();
  const t = S.tx.find(x => x.id === el.dataset.id); if (!t) return;
  if (await marcarConferido([t.id], !t.conferido)) renderTxCorpo();
};
A.loteConf = async el => {
  const v = el.dataset.v === '1';
  if (await marcarConferido([...S.txSel], v)) { toast(v ? 'Marcadas como conferidas.' : 'Conferência desfeita.'); S.txSel.clear(); renderTxCorpo(); }
};
// saldo considerando só o que já foi conferido com o extrato
function saldoConferido(contaId) {
  const c = S.mC.get(contaId); if (!c) return null;
  const ids = new Set([contaId]);
  let s = +c.saldo_inicial || 0, falta = 0;
  S.tx.forEach(t => {
    if (!t.pago || (t.conta_id !== contaId && t.conta_destino_id !== contaId)) return;
    if (t.conferido) s += sinalTx(t, ids) || 0; else if (t.data <= hoje()) falta++;
  });
  return { saldo: cent(s), falta };
}
