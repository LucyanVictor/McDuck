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
      row.closest('.txm').classList.add('mexe');
      if (aberto && aberto !== row) fecha();
      const max = LARG * +row.closest('.txm').dataset.n;
      ini.dx = Math.max(-max - 20, Math.min(0, ini.base + dx));
      row.style.transform = `translateX(${ini.dx}px)`;
    }, { passive: true });
    row.addEventListener('touchend', () => {
      clearTimeout(timer); row.closest('.txm')?.classList.remove('mexe'); if (!ini || ini.row !== row) return;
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

/* =====================================================================
   LINHA DO TEMPO (movimentações): próximos, hoje, ontem…
   ===================================================================== */
function itemTimeline(t, v, swipe = true) {
  const c = S.mCat.get(t.categoria_id), isT = t.tipo === 'transferencia', co = S.mC.get(t.conta_id), cd = S.mC.get(t.conta_destino_id);
  const venc = !t.pago && !t.virtual && t.data < hoje(), fut = !t.pago || t.virtual;
  const sub = isT ? `${esc(co?.nome || '?')} → ${esc(cd?.nome || '?')}` : `${esc(c?.nome || 'Sem categoria')} · ${esc(co?.nome || '—')}`;
  const st = t.virtual ? '<span class="av-t">previsto</span>' : !t.pago ? `<span class="${venc ? 'neg' : 'av-t'}">${venc ? 'vencida' : 'pendente'}</span>` : t.conferido ? `<span class="ok-t">${ic('check', 11)} conferida</span>` : '';
  const valor = `<b class="txm-v ${v == null ? 'neu' : v > 0 ? 'pos' : ''}">${v == null ? fmt(t.valor) : fmtS(v)}</b>`;
  const corpo = `${S.txSel.has(t.id) ? `<span class="tile sm fixo tile-sel">${ic('check', 16)}</span>` : iconeTx(t)}<div class="txm-tx"><b>${esc(t.descricao)}</b><small>${sub}${st ? ' · ' + st : ''}</small></div>${valor}`;
  if (t.virtual) return `<div class="tl-it fut"><div class="txm-row">${corpo}${t.primeira ? `<button class="btn mini" data-a="lancarRec" data-id="${t.rec.id}">${ic('check', 13)} Lançar</button>` : ''}</div></div>`;
  if (!swipe) return `<div class="tl-it ${fut ? 'fut' : ''}"><div class="txm-row" data-a="editTx" data-id="${t.id}">${corpo}</div></div>`;
  const acts = `<button class="sw-pago" data-a="swPago" data-id="${t.id}">${ic(t.pago ? 'pendencias' : 'check', 18)}<span>${t.pago ? 'Pendente' : 'Pagar'}</span></button>` +
    (t.pago ? `<button class="sw-conf" data-a="swConf" data-id="${t.id}">${ic('check', 18)}<span>${t.conferido ? 'Desfazer' : 'Conferir'}</span></button>` : '');
  return `<div class="txm tl-it ${fut ? 'fut' : ''} ${S.txSel.has(t.id) ? 'sel' : ''}" data-id="${t.id}" data-n="${t.pago ? 2 : 1}"><div class="txm-acts">${acts}</div><div class="txm-row" data-a="editTx" data-id="${t.id}">${corpo}</div></div>`;
}
function grupoTimeline(d, itens, tot, extra = '', sd = null) {
  const h = hoje(), cls = d > h ? 'futuro' : d === h ? 'hoje' : '';
  const dir = sd ? `<span class="tl-saldo" title="${sd.rot} no fim do dia">${sd.rot} <b class="${sd.v < 0 ? 'neg' : ''}">${fmt(sd.v)}</b></span>` : `<span class="${tot > 0 ? 'pos' : ''}">${tot ? fmtS(tot) : ''}</span>`;
  return `<div class="tl-grupo ${cls}"><span class="tl-ponto"></span><div class="tl-cab"><span>${rotuloDia(d)}${extra}</span>${dir}</div>${itens}</div>`;
}
// Transações: linha do tempo com a lista filtrada
function listaTimeline(lista, valorDe, saldoDia) {
  const h = hoje(), grupos = porDia(lista, valorDe);
  let corpo = '', marcouHoje = false;
  const desc = S.txOrd.d < 0;
  grupos.forEach(([d, ts, tot]) => {
    if (!marcouHoje && (desc ? d < h : d > h) && !grupos.some(g => g[0] === h)) { corpo += `<div class="tl-grupo hoje tl-vazio"><span class="tl-ponto"></span><div class="tl-cab"><span>Hoje, ${+h.slice(8)} de ${MESES[+h.slice(5, 7) - 1]}</span><span class="sub">nada lançado</span></div></div>`; marcouHoje = true; }
    if (d === h) marcouHoje = true;
    corpo += grupoTimeline(d, ts.map(t => itemTimeline(t, valorDe(t))).join(''), tot, d > h ? ' · próximos' : '', saldoDia ? saldoDia(d) : null);
  });
  return `<div class="tl">${corpo}</div><p class="txm-dica">${ehCelular() ? 'Deslize uma transação para o lado para pagar ou conferir. Toque e segure para selecionar várias.' : 'Clique numa transação para editar. Use a visão Tabela para selecionar várias de uma vez.'}</p>`;
}
// Início: próximos 7 dias + últimas movimentações
function timelineInicio() {
  const h = hoje(), lim = somaDias(h, 7), vis = txVis();
  const prox = [...vis.filter(t => !t.pago && t.data <= lim), ...previstas(lim)].sort((a, b) => a.data.localeCompare(b.data)).slice(0, 4);
  const rec = vis.filter(t => t.pago && t.data <= h).sort((a, b) => b.data.localeCompare(a.data) || (b.criado_em || '').localeCompare(a.criado_em || '')).slice(0, 7);
  const val = t => t.tipo === 'transferencia' ? null : sinalTx(t);
  if (!prox.length && !rec.length) return vazioRico('timeline', 'Nenhuma movimentação ainda', 'Lance a primeira transação do mês.', `<button class="btn pri" data-a="novaTx">${ic('mais', 15)} Lançar</button>`);
  let out = '';
  if (prox.length) out += `<div class="tl-grupo futuro"><span class="tl-ponto"></span><div class="tl-cab"><span>Próximos 7 dias</span><span>${fmt(soma(prox.filter(t => t.tipo !== 'receita'), t => +t.valor))} a pagar</span></div>${prox.map(t => itemTimeline(t, val(t), false).replace('<small>', `<small>${t.data < h ? '' : rotuloDia(t.data).split(',')[0] + ' · '}`)).join('')}</div>`;
  porDia(rec, val).forEach(([d, ts, tot]) => out += grupoTimeline(d, ts.map(t => itemTimeline(t, val(t), false)).join(''), tot));
  return `<div class="tl tl-mini">${out}</div>`;
}
