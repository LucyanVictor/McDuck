/* =====================================================================
   VERSÃO 6: visual — lista agrupada por dia, lista em cartões no celular
   com deslizar, estados vazios, esqueleto de carregamento
   ===================================================================== */
const ehCelular = () => matchMedia('(max-width:860px)').matches;
matchMedia('(max-width:860px)').addEventListener('change', () => { if (S.user && S.rota === 'transacoes') renderTxCorpo(); });

const DIAS_SEM = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
function rotuloDia(d) {
  const h = hoje(), dd = diffDias(d, h);
  const [y, m, dia] = d.split('-').map(Number), sem = DIAS_SEM[new Date(y, m - 1, dia).getDay()];
  const base = `${+dia} de ${MESES[m - 1]}${y !== +h.slice(0, 4) ? ` de ${y}` : ''}`;
  return dd === 0 ? `Hoje, ${base}` : dd === 1 ? `Ontem, ${base}` : dd === -1 ? `Amanhã, ${base}` : `${sem}, ${base}`;
}
// agrupa mantendo a ordem da lista: [[data, transações, total do dia]]
function porDia(lista, valorDe) {
  const g = [];
  lista.forEach(t => { let u = g[g.length - 1]; if (!u || u[0] !== t.data) g.push(u = [t.data, [], 0]); u[1].push(t); u[2] += valorDe(t) || 0; });
  g.forEach(u => u[2] = cent(u[2]));
  return g;
}
function iconeTx(t) {
  if (t.tipo === 'transferencia') return `<span class="tile sm fixo tile-neutro">${icoHtml('ti:arrows-exchange')}</span>`;
  const c = S.mCat.get(t.categoria_id);
  return c ? tile(c.icone, c.cor, 'sm') : `<span class="tile sm fixo tile-neutro">${icoHtml('ti:question-mark')}</span>`;
}
function vazioRico(icone, titulo, texto, botoes = '') {
  return `<div class="vazio-rico"><span class="vr-ico"><i class="ti ti-${icone}" aria-hidden="true"></i></span><b>${esc(titulo)}</b><p>${esc(texto)}</p>${botoes ? `<div class="vr-bts">${botoes}</div>` : ''}</div>`;
}

/* ---------- lista em cartões (celular) ---------- */
function listaTxCelular(lista, valorDe, agrupa) {
  const item = t => {
    const c = S.mCat.get(t.categoria_id), isT = t.tipo === 'transferencia', co = S.mC.get(t.conta_id), cd = S.mC.get(t.conta_destino_id), v = valorDe(t);
    const venc = !t.pago && t.data < hoje();
    const sub = [isT ? `${esc(co?.nome || '?')} → ${esc(cd?.nome || '?')}` : `${esc(c?.nome || 'Sem categoria')} · ${esc(co?.nome || '—')}`];
    if (!agrupa) sub.unshift(dataBR(t.data).slice(0, 5));
    const st = !t.pago ? `<span class="${venc ? 'neg' : 'av-t'}">${venc ? 'Vencida' : 'Pendente'}</span>` : t.conferido ? `<span class="ok-t">${ic('check', 11)} conferida</span>` : '';
    const acts = `<button class="sw-pago" data-a="swPago" data-id="${t.id}">${ic(t.pago ? 'pendencias' : 'check', 18)}<span>${t.pago ? 'Pendente' : 'Pagar'}</span></button>` +
      (t.pago ? `<button class="sw-conf" data-a="swConf" data-id="${t.id}">${ic('check', 18)}<span>${t.conferido ? 'Desfazer' : 'Conferir'}</span></button>` : '');
    return `<div class="txm ${S.txSel.has(t.id) ? 'sel' : ''}" data-id="${t.id}" data-n="${t.pago ? 2 : 1}"><div class="txm-acts">${acts}</div>
      <div class="txm-row" data-a="editTx" data-id="${t.id}">${S.txSel.has(t.id) ? `<span class="tile sm fixo tile-sel">${ic('check', 16)}</span>` : iconeTx(t)}
        <div class="txm-tx"><b>${esc(t.descricao)}</b><small>${sub.join(' · ')}${st ? ' · ' + st : ''}</small></div>
        <b class="txm-v ${v == null ? 'neu' : v > 0 ? 'pos' : ''}">${v == null ? fmt(t.valor) : fmtS(v)}</b></div></div>`;
  };
  const corpo = agrupa
    ? porDia(lista, valorDe).map(([d, ts, tot]) => `<div class="txm-dia"><span>${rotuloDia(d)}</span><span class="${tot > 0 ? 'pos' : ''}">${tot ? fmtS(tot) : ''}</span></div>${ts.map(item).join('')}`).join('')
    : lista.map(item).join('');
  return `<div class="card p0 txm-lista">${corpo}</div><p class="txm-dica">Deslize uma transação para o lado para pagar ou conferir. Toque e segure para selecionar várias.</p>`;
}
function ligarListaCelular(box) {
  const LARG = 78;
  let aberto = null, ini = null, bloqueiaClique = false, timer = null;
  const fecha = () => { if (aberto) { aberto.style.transform = ''; aberto.closest('.txm').classList.remove('aberto'); aberto = null; } };
  const alternaSel = id => { S.txSel.has(id) ? S.txSel.delete(id) : S.txSel.add(id); navigator.vibrate?.(12); renderTxCorpo(); };
  box.querySelectorAll('.txm-row').forEach(row => {
    row.addEventListener('touchstart', e => {
      const p = e.touches[0]; ini = { x: p.clientX, y: p.clientY, row, dx: 0, horiz: null, base: row === aberto ? -LARG * +row.closest('.txm').dataset.n : 0 };
      row.style.transition = 'none';
      clearTimeout(timer); timer = setTimeout(() => { if (ini && !ini.horiz) { bloqueiaClique = true; fecha(); alternaSel(row.dataset.id); ini = null; } }, 520);
    }, { passive: true });
    row.addEventListener('touchmove', e => {
      if (!ini || ini.row !== row) return;
      const p = e.touches[0], dx = p.clientX - ini.x, dy = p.clientY - ini.y;
      if (ini.horiz === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) { ini.horiz = Math.abs(dx) > Math.abs(dy); clearTimeout(timer); }
      if (!ini.horiz) return;
      if (aberto && aberto !== row) fecha();
      const max = LARG * +row.closest('.txm').dataset.n;
      ini.dx = Math.max(-max - 20, Math.min(0, ini.base + dx));
      row.style.transform = `translateX(${ini.dx}px)`;
    }, { passive: true });
    row.addEventListener('touchend', () => {
      clearTimeout(timer); if (!ini || ini.row !== row) return;
      row.style.transition = '';
      if (ini.horiz) {
        bloqueiaClique = true;
        const max = LARG * +row.closest('.txm').dataset.n;
        if (ini.dx < -max / 2) { row.style.transform = `translateX(${-max}px)`; aberto = row; row.closest('.txm').classList.add('aberto'); } else { row.style.transform = ''; if (aberto === row) aberto = null; row.closest('.txm').classList.remove('aberto'); }
        setTimeout(() => bloqueiaClique = false, 350);
      }
      ini = null;
    });
  });
  box.addEventListener('click', e => {
    const row = e.target.closest('.txm-row'); if (!row) return;
    if (bloqueiaClique) { e.stopPropagation(); e.preventDefault(); bloqueiaClique = false; return; }
    if (aberto) { e.stopPropagation(); e.preventDefault(); fecha(); return; }
    if (S.txSel.size) { e.stopPropagation(); e.preventDefault(); alternaSel(row.dataset.id); }
  }, true);
}
A.swPago = async (el, e) => {
  e?.stopPropagation();
  const t = S.tx.find(x => x.id === el.dataset.id); if (!t) return;
  await upd('transacoes', t.id, { pago: !t.pago });
  toast(t.pago ? 'Voltou para pendente.' : 'Marcado como pago.');
  if (!t.pago) chuvaMoedas(14);
  await recarregar();
};
A.swConf = async (el, e) => {
  e?.stopPropagation();
  const t = S.tx.find(x => x.id === el.dataset.id); if (!t) return;
  if (await marcarConferido([t.id], !t.conferido)) { toast(t.conferido ? 'Conferida com o extrato.' : 'Conferência desfeita.'); renderTxCorpo(); }
};

/* ---------- esqueleto de carregamento ---------- */
function esqueleto() {
  const lin = w => `<div class="esq-lin"><span class="sk" style="width:34px;height:34px;border-radius:10px"></span><span style="flex:1"><span class="sk" style="width:${w}%;height:11px"></span><span class="sk" style="width:${w / 2}%;height:9px;margin-top:7px"></span></span><span class="sk" style="width:74px;height:11px"></span></div>`;
  return `<div class="esq" aria-busy="true" aria-label="Carregando"><span class="sk" style="width:120px;height:11px"></span><span class="sk" style="width:220px;height:26px;margin:.5rem 0 1.4rem"></span>
    <div class="esq-cards"><span class="sk"></span><span class="sk"></span><span class="sk"></span></div>
    <div class="card p0" style="margin-top:1rem">${[52, 38, 64, 45, 58, 34].map(lin).join('')}</div></div>`;
}
