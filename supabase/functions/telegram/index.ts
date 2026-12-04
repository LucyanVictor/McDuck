// McDuck — bot do Telegram para lançar transações por mensagem.
// Supabase › Edge Functions › função "telegram". Segredos usados:
//   TELEGRAM_TOKEN    token do bot (do @BotFather)
//   TELEGRAM_SEGREDO  uma senha qualquer, a mesma usada no setWebhook
//   TELEGRAM_CHAT_ID  o seu código de chat (o bot informa na primeira mensagem)
//   MCDUCK_EMAIL      opcional: o e-mail do login do McDuck (se houver mais de um usuário)
import { createClient } from "jsr:@supabase/supabase-js@2";

const TOKEN = Deno.env.get("TELEGRAM_TOKEN") ?? "";
const SEGREDO = Deno.env.get("TELEGRAM_SEGREDO") ?? "";
const CHAT = (Deno.env.get("TELEGRAM_CHAT_ID") ?? "").trim();
const EMAIL = (Deno.env.get("MCDUCK_EMAIL") ?? "").trim().toLowerCase();
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

// ===================== PARSER (puro, testável) =====================
// @@INICIO_PARSER
const norm = (s: any) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const PARADAS = new Set(["de", "da", "do", "das", "dos", "e"]);
const toks = (s: any) => norm(s).split(/[^a-z0-9]+/).filter((w) => w && !PARADAS.has(w));
const semParcela = (d: any) => String(d ?? "").replace(/\s*\(\d+\/\d+\)\s*$/, "");
const pad = (n: number) => String(n).padStart(2, "0");
function hojeBR(): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return p; // AAAA-MM-DD
}
function somaDias(iso: string, n: number) { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function somaMeses(iso: string, n: number) {
  const [y, m, d] = iso.split("-").map(Number); const alvo = new Date(Date.UTC(y, m - 1 + n, 1));
  const ult = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  return `${alvo.getUTCFullYear()}-${pad(alvo.getUTCMonth() + 1)}-${pad(Math.min(d, ult))}`;
}
const fmt = (v: number) => "R$ " + Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataBR = (iso: string, hoje = hojeBR()) => iso === hoje ? "hoje" : iso === somaDias(hoje, -1) ? "ontem" : `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

function lerValor(w: string): number | null {
  let s = w.replace(/^r\$/i, "").replace(/^\+/, "");
  if (!/^\d{1,3}(\.\d{3})+(,\d{1,2})?$|^\d+(,\d{1,2})?$|^\d+\.\d{1,2}$/.test(s)) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const v = Math.round(parseFloat(s) * 100) / 100;
  return v > 0 ? v : null;
}
function lerData(w: string, hoje: string): string | null {
  const n = norm(w);
  if (n === "hoje") return hoje;
  if (n === "ontem") return somaDias(hoje, -1);
  if (n === "anteontem") return somaDias(hoje, -2);
  const m = n.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/);
  if (!m) return null;
  let a = m[3] ? +m[3] : +hoje.slice(0, 4); if (a < 100) a += 2000;
  const d = +m[1], me = +m[2]; if (d < 1 || d > 31 || me < 1 || me > 12) return null;
  return `${a}-${pad(me)}-${pad(d)}`;
}

type Conta = { id: string; nome: string; tipo: string; arquivada?: boolean };
// acha a conta pelas últimas palavras (ex.: "... nubank lucyan", "... mercado pago")
function acharConta(palavras: string[], contas: Conta[]) {
  const ativas = contas.filter((c) => !c.arquivada);
  const tokC = new Map(ativas.map((c) => [c.id, toks(c.nome).concat(c.tipo === "cartao" ? ["cartao", "credito"] : [])]));
  const casa = (w: string, ts: string[]) => ts.some((t) => t === w || (w.length >= 4 && t.startsWith(w)));
  for (let k = Math.min(4, palavras.length); k >= 1; k--) {
    const fim = palavras.slice(-k).map(norm).filter((w) => !PARADAS.has(w));
    if (!fim.length) continue;
    const cands = ativas.filter((c) => fim.every((w) => casa(w, tokC.get(c.id)!)));
    if (!cands.length) continue;
    const menor = Math.min(...cands.map((c) => tokC.get(c.id)!.length));
    const melhores = cands.filter((c) => tokC.get(c.id)!.length === menor);
    return { k, contas: melhores.length === 1 ? melhores : cands.sort((a, b) => tokC.get(a.id)!.length - tokC.get(b.id)!.length) , unica: melhores.length === 1 };
  }
  return null;
}

export function interpretar(texto: string, contas: Conta[], hoje = hojeBR()) {
  const r: any = { tipo: "despesa", valor: null, data: hoje, parcelas: 1, pago: true, desc: "", conta: null, destino: null, candidatos: null, candDestino: null };
  let ws = texto.trim().replace(/\s+/g, " ").split(" ");
  const n0 = norm(ws[0] || "");
  if (/^(recebi|receb\w*|receita|entrada|entrou|ganhei|\+)$/.test(n0)) { r.tipo = "receita"; ws = ws.slice(1); }
  else if (/^(transferi|transf\w*|tr)$/.test(n0)) { r.tipo = "transferencia"; ws = ws.slice(1); }
  const resto: string[] = [];
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i], n = norm(w), prox = norm(ws[i + 1] || "");
    if (n === "r$") continue;
    const dt = lerData(w, hoje); if (dt) { r.data = dt; continue; }
    if (/^\d{1,3}x$/.test(n)) { r.parcelas = +n.slice(0, -1); continue; }
    if (/^\d{1,3}$/.test(n) && (prox === "x" || prox === "vezes" || prox === "parcelas") && r.valor != null) { r.parcelas = +n; i++; continue; }
    if (n === "em" && /^\d{1,3}x?$/.test(prox)) continue;
    if (n === "pendente" || n === "agendado" || n === "agendada") { r.pago = false; continue; }
    if (n === "a" && prox === "pagar") { r.pago = false; i++; continue; }
    if (r.valor == null) { const v = lerValor(w); if (v != null) { if (w.startsWith("+")) r.tipo = "receita"; r.valor = v; resto.push("\u0000"); continue; } }
    resto.push(w);
  }
  r.parcelas = Math.max(1, Math.min(120, r.parcelas));
  const limpa = (l: string[]) => l.filter((w) => w !== "\u0000");
  if (r.tipo === "transferencia") {
    const tudo = limpa(resto), iP = tudo.findIndex((w) => /^(para|pra|p\/|->|→)$/i.test(w));
    const esq = iP >= 0 ? tudo.slice(0, iP) : tudo, dir = iP >= 0 ? tudo.slice(iP + 1) : [];
    const a = acharConta(esq, contas), b = acharConta(dir, contas);
    if (a) { if (a.unica) r.conta = a.contas[0]; else r.candidatos = a.contas; }
    if (b) { if (b.unica) r.destino = b.contas[0]; else r.candDestino = b.contas; }
    r.desc = esq.slice(0, esq.length - (a?.k || 0)).join(" ") || "Transferência";
    return r;
  }
  // formato: descrição VALOR banco — o banco vem depois do valor; sem nada depois, procura no fim (deixando a descrição)
  const iv = resto.indexOf("\u0000"), antes = resto.slice(0, iv), depois = resto.slice(iv + 1);
  const alvo = depois.length ? depois : antes.length > 1 ? antes : [];
  const a = alvo.length ? acharConta(alvo, contas) : null;
  let desc = depois.length ? antes.concat(a ? depois.slice(0, depois.length - a.k) : depois) : a ? antes.slice(0, antes.length - a.k) : antes;
  if (a) { if (a.unica) r.conta = a.contas[0]; else r.candidatos = a.contas; }
  while (desc.length && /^(no|na|em|com|pelo|pela|de|do|da|via|cartao|cartão)$/i.test(desc[desc.length - 1])) desc = desc.slice(0, -1);
  r.desc = desc.join(" ").trim();
  if (r.desc) r.desc = r.desc[0].toUpperCase() + r.desc.slice(1);
  return r;
}

// categoria/pessoa/conta pelo histórico e pelas regras (igual ao app)
export function completar(r: any, ctx: { regras: any[]; hist: any[]; categorias: any[]; contas: Conta[] }) {
  const d = norm(r.desc);
  if (r.tipo !== "transferencia") {
    const regra = d ? ctx.regras.find((x) => x.termo && d.includes(norm(x.termo))) : null;
    const iguais = ctx.hist.filter((t) => t.tipo === r.tipo && norm(semParcela(t.descricao)) === d);
    const prim = toks(r.desc)[0];
    const parecidos = iguais.length ? iguais : prim && prim.length >= 3 ? ctx.hist.filter((t) => t.tipo === r.tipo && toks(semParcela(t.descricao))[0] === prim) : [];
    const maisComum = (campo: string) => { const c = new Map<string, number>(); parecidos.forEach((t) => t[campo] && c.set(t[campo], (c.get(t[campo]) || 0) + 1)); return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null; };
    r.categoria_id = regra?.categoria_id || maisComum("categoria_id") || ctx.categorias.find((c) => c.tipo === r.tipo && norm(c.nome) === d)?.id || null;
    r.pessoa_id = regra?.pessoa_id || maisComum("pessoa_id") || null;
    if (!r.conta && !r.candidatos) { const cid = maisComum("conta_id"); const c = ctx.contas.find((x) => x.id === cid && !x.arquivada); if (c) { r.conta = c; r.contaPeloHistorico = true; } }
    if (!r.desc) r.desc = ctx.categorias.find((c) => c.id === r.categoria_id)?.nome || (r.tipo === "receita" ? "Receita" : "Despesa");
  }
  return r;
}
export function linhas(r: any) {
  const base = { tipo: r.tipo, descricao: r.desc, conta_id: r.conta.id, conta_destino_id: r.tipo === "transferencia" ? r.destino.id : null,
    categoria_id: r.tipo === "transferencia" ? null : r.categoria_id, pessoa_id: r.tipo === "transferencia" ? null : r.pessoa_id, pago: r.pago };
  if (r.parcelas <= 1) return [{ ...base, valor: r.valor, data: r.data }];
  const n = r.parcelas, parc = Math.floor(r.valor * 100 / n) / 100, prim = Math.round((r.valor - parc * (n - 1)) * 100) / 100;
  return Array.from({ length: n }, (_, i) => ({ ...base, descricao: `${r.desc} (${i + 1}/${n})`, valor: i === 0 ? prim : parc, data: somaMeses(r.data, i), pago: i === 0 ? r.pago : false }));
}
// @@FIM_PARSER

// ===================== TELEGRAM =====================
async function tg(metodo: string, corpo: any) {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${metodo}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
  return r.json();
}
const enviar = (chat: number | string, texto: string, botoes?: any[][]) =>
  tg("sendMessage", { chat_id: chat, text: texto, parse_mode: "HTML", disable_web_page_preview: true, ...(botoes ? { reply_markup: { inline_keyboard: botoes } } : {}) });
const h = (s: any) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

let UID: string | null = null;
async function usuario() {
  if (UID) return UID;
  const { data, error } = await sb.auth.admin.listUsers({ perPage: 50 });
  if (error) throw error;
  const us = data.users;
  const u = EMAIL ? us.find((x) => (x.email || "").toLowerCase() === EMAIL) : us.length === 1 ? us[0] : null;
  if (!u) throw new Error(EMAIL ? `Nenhum usuário com o e-mail ${EMAIL}.` : "Há mais de um usuário: configure o segredo MCDUCK_EMAIL.");
  return (UID = u.id);
}
async function todas(tabela: string, colunas: string, filtro: (q: any) => any) {
  const out: any[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await filtro(sb.from(tabela).select(colunas)).range(de, de + 999);
    if (error) throw error; out.push(...data); if (data.length < 1000) break;
  }
  return out;
}
async function contexto(uid: string) {
  const [contas, categorias, regras, hist] = await Promise.all([
    todas("contas", "id,nome,tipo,arquivada,saldo_inicial", (q) => q.eq("user_id", uid)),
    todas("categorias", "id,nome,tipo", (q) => q.eq("user_id", uid)),
    todas("regras", "termo,categoria_id,pessoa_id", (q) => q.eq("user_id", uid)),
    sb.from("transacoes").select("descricao,tipo,conta_id,categoria_id,pessoa_id").eq("user_id", uid).order("data", { ascending: false }).limit(2000).then((x) => x.data || []),
  ]);
  return { contas, categorias, regras, hist };
}
async function saldo(uid: string, conta: any) {
  const tx = await todas("transacoes", "tipo,valor,conta_id,conta_destino_id", (q) => q.eq("user_id", uid).eq("pago", true).or(`conta_id.eq.${conta.id},conta_destino_id.eq.${conta.id}`));
  let s = +conta.saldo_inicial || 0;
  for (const t of tx) {
    const v = +t.valor;
    if (t.tipo === "receita" && t.conta_id === conta.id) s += v;
    else if (t.tipo === "despesa" && t.conta_id === conta.id) s -= v;
    else if (t.tipo === "transferencia") { if (t.conta_id === conta.id) s -= v; if (t.conta_destino_id === conta.id) s += v; }
  }
  return Math.round(s * 100) / 100;
}
async function guardar(uid: string, chat: any, tipo: string, dados: any) {
  const { data, error } = await sb.from("bot_pendente").insert({ user_id: uid, chat_id: String(chat), tipo, dados }).select("id").single();
  if (error) throw error; return data.id as number;
}

const AJUDA = `<b>McDuck no Telegram</b> 🦆
Mande o lançamento numa linha: <i>descrição valor banco</i>

<code>mercado 152,40 nubank</code>
<code>uber 23,90 c6</code>
<code>recebi 823 charles maria raquel</code>
<code>monitor 510,20 10x mercado pago</code>
<code>ontem farmácia 45 inter</code>
<code>05/12 luz 180 inter pendente</code>
<code>transferi 200 nubank para inter</code>

<b>Comandos</b>
<code>saldo</code> — saldo de todas as contas
<code>saldo nubank</code> — saldo de uma conta
<code>desfazer</code> — apaga o último lançamento

Se não disser o banco, uso o que você costuma usar para aquela descrição. A categoria vem das suas Regras e do histórico.`;

async function lancar(uid: string, chat: any, r: any, ctx: any) {
  const ls = linhas(r).map((l) => ({ ...l, user_id: uid }));
  const lote = await guardar(uid, chat, "feito", { ids: [] });
  const { data, error } = await sb.from("transacoes").insert(ls.map((l) => ({ ...l, import_id: `telegram:${lote}` }))).select("id");
  if (error) throw error;
  await sb.from("bot_pendente").update({ dados: { ids: data.map((x: any) => x.id) } }).eq("id", lote);
  const cat = ctx.categorias.find((c: any) => c.id === r.categoria_id);
  const s = await saldo(uid, ctx.contas.find((c: any) => c.id === r.conta.id));
  const nome = { despesa: "Despesa", receita: "Receita", transferencia: "Transferência" }[r.tipo as string];
  let msg = `✅ <b>${nome} lançada</b>\n${h(r.desc)} · <b>${fmt(r.valor)}</b>${r.parcelas > 1 ? ` em ${r.parcelas}× de ${fmt(ls[1].valor)}` : ""}\n`;
  msg += r.tipo === "transferencia" ? `🏦 ${h(r.conta.nome)} → ${h(r.destino.nome)}` : `🏦 ${h(r.conta.nome)}${r.contaPeloHistorico ? " <i>(a de costume)</i>" : ""}\n🏷️ ${cat ? h(cat.nome) : "<i>sem categoria</i>"}`;
  msg += `\n📅 ${dataBR(r.data)}${r.pago ? "" : " · <i>pendente</i>"}`;
  msg += `\n\nSaldo de ${h(r.conta.nome)}: <b>${fmt(s)}</b>`;
  await enviar(chat, msg, [[{ text: "↩️ Desfazer", callback_data: `u:${lote}` }]]);
}
async function desfazer(uid: string, chat: any, lote?: number) {
  let q = sb.from("bot_pendente").select("id,dados").eq("user_id", uid).eq("tipo", "feito");
  q = lote ? q.eq("id", lote) : q.order("id", { ascending: false }).limit(1);
  const { data } = await q; const row = data?.[0];
  if (!row || !row.dados?.ids?.length) return enviar(chat, "Não encontrei nada para desfazer.");
  const { data: tx } = await sb.from("transacoes").select("descricao,valor").in("id", row.dados.ids);
  await sb.from("transacoes").delete().in("id", row.dados.ids).eq("user_id", uid);
  await sb.from("bot_pendente").delete().eq("id", row.id);
  if (!tx?.length) return enviar(chat, "Esse lançamento já tinha sido apagado.");
  return enviar(chat, `↩️ Desfeito: ${h(semParcela(tx[0].descricao))} (${tx.length > 1 ? tx.length + " parcelas" : fmt(tx[0].valor)}).`);
}
async function perguntarConta(uid: string, chat: any, r: any, cands: any[], campo: "conta" | "destino", ctx: any) {
  const uso = new Map<string, number>(); ctx.hist.forEach((t: any) => t.conta_id && uso.set(t.conta_id, (uso.get(t.conta_id) || 0) + 1));
  const lista = (cands?.length ? cands : ctx.contas.filter((c: any) => !c.arquivada)).slice().sort((a: any, b: any) => (uso.get(b.id) || 0) - (uso.get(a.id) || 0)).slice(0, 8);
  const id = await guardar(uid, chat, "pergunta", { r, campo, ids: lista.map((c: any) => c.id) });
  const botoes = lista.map((c: any, i: number) => [{ text: c.nome, callback_data: `c:${id}:${i}` }]);
  botoes.push([{ text: "Cancelar", callback_data: `x:${id}` }]);
  await enviar(chat, campo === "destino" ? `Para qual conta vai a transferência de <b>${fmt(r.valor)}</b>?` : `Em qual conta foi <b>${h(r.desc || "o lançamento")}</b> de <b>${fmt(r.valor)}</b>?`, botoes);
}
async function seguir(uid: string, chat: any, r: any, ctx: any) {
  if (!r.conta) return perguntarConta(uid, chat, r, r.candidatos, "conta", ctx);
  if (r.tipo === "transferencia" && !r.destino) return perguntarConta(uid, chat, r, r.candDestino, "destino", ctx);
  if (r.tipo === "transferencia" && r.destino.id === r.conta.id) return enviar(chat, "A conta de origem e a de destino são a mesma. Mande de novo, por exemplo: <code>transferi 200 nubank para inter</code>");
  return lancar(uid, chat, r, ctx);
}

async function tratarTexto(chat: any, texto: string) {
  const uid = await usuario(); const t = norm(texto);
  if (/^\/?(start|ajuda|help|\?)$/.test(t)) return enviar(chat, AJUDA);
  if (/^\/?(desfazer|apagar ultimo|cancelar)$/.test(t)) return desfazer(uid, chat);
  const ctx = await contexto(uid);
  const mS = t.match(/^\/?saldos?\s*(.*)$/);
  if (mS) {
    if (mS[1]) {
      const a = acharConta(mS[1].split(" "), ctx.contas);
      if (!a) return enviar(chat, "Não encontrei essa conta.");
      const ls = await Promise.all(a.contas.slice(0, 5).map(async (c: any) => `${h(c.nome)}: <b>${fmt(await saldo(uid, c))}</b>`));
      return enviar(chat, ls.join("\n"));
    }
    const ativas = ctx.contas.filter((c: any) => !c.arquivada);
    const vals = await Promise.all(ativas.map(async (c: any) => ({ c, v: await saldo(uid, c) })));
    const disp = vals.filter((x) => ["corrente", "outro"].includes(x.c.tipo));
    const linha = (x: any) => `${x.v < 0 ? "🔴" : "🟢"} ${h(x.c.nome)}: <b>${fmt(x.v)}</b>`;
    let msg = `💰 <b>Disponível em contas: ${fmt(disp.reduce((s, x) => s + x.v, 0))}</b>\n\n` + disp.sort((a, b) => b.v - a.v).map(linha).join("\n");
    const cart = vals.filter((x) => x.c.tipo === "cartao" && x.v), inv = vals.filter((x) => x.c.tipo === "investimento" && x.v);
    if (cart.length) msg += `\n\n💳 <b>Cartões</b>\n` + cart.map(linha).join("\n");
    if (inv.length) msg += `\n\n📈 <b>Investimentos</b>\n` + inv.map(linha).join("\n");
    return enviar(chat, msg);
  }
  const r = interpretar(texto, ctx.contas);
  if (r.valor == null) return enviar(chat, `Não entendi o valor. Mande assim: <code>mercado 152,40 nubank</code>\n\nDigite <code>ajuda</code> para ver os exemplos.`);
  completar(r, ctx);
  return seguir(uid, chat, r, ctx);
}
async function tratarBotao(q: any) {
  const chat = q.message.chat.id, [acao, id, idx] = String(q.data).split(":");
  await tg("answerCallbackQuery", { callback_query_id: q.id });
  const uid = await usuario();
  if (acao === "u") return desfazer(uid, chat, +id);
  const { data: row } = await sb.from("bot_pendente").select("*").eq("id", +id).eq("user_id", uid).maybeSingle();
  await tg("editMessageReplyMarkup", { chat_id: chat, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } });
  if (!row) return enviar(chat, "Essa pergunta expirou. Mande o lançamento de novo.");
  await sb.from("bot_pendente").delete().eq("id", row.id);
  if (acao === "x") return enviar(chat, "Cancelado.");
  const ctx = await contexto(uid), r = row.dados.r, conta = ctx.contas.find((c: any) => c.id === row.dados.ids[+idx]);
  if (!conta) return enviar(chat, "Conta não encontrada.");
  r[row.dados.campo] = conta; if (row.dados.campo === "conta") r.contaPeloHistorico = false;
  return seguir(uid, chat, r, ctx);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("McDuck bot ok");
  if (SEGREDO && req.headers.get("x-telegram-bot-api-secret-token") !== SEGREDO) return new Response("negado", { status: 401 });
  const up = await req.json().catch(() => ({}));
  const msg = up.message || up.edited_message, q = up.callback_query;
  const chat = msg?.chat?.id ?? q?.message?.chat?.id;
  if (!chat) return new Response("ok");
  try {
    if (!CHAT) { await enviar(chat, `Olá! Seu código de chat é <code>${chat}</code>.\nColoque esse número no segredo <b>TELEGRAM_CHAT_ID</b> do Supabase e me mande uma mensagem de novo.`); return new Response("ok"); }
    if (String(chat) !== CHAT) return new Response("ok"); // ignora qualquer outra pessoa
    if (q) await tratarBotao(q);
    else if (msg?.text) await tratarTexto(chat, msg.text);
  } catch (e) {
    console.error(e);
    await enviar(chat, `⚠️ Deu um erro: ${h((e as Error).message || e)}`);
  }
  return new Response("ok");
});
