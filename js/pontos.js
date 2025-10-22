// js/pontos.js
import { sb } from "./supa.js";

const $ = (s, r=document) => r.querySelector(s);

// === UI de erro amigável (evita tela travada se o backend retornar erro) ===
function fatalUI(msg){
  const main = document.querySelector('main');
  if (!main) { alert(msg); return; }
  main.innerHTML = `
    <section class="max-w-2xl mx-auto p-6 card mt-10">
      <h2 class="text-xl font-semibold mb-2">Não foi possível carregar</h2>
      <p class="text-sm muted">${escapeHtml(String(msg))}</p>
      <p class="text-sm muted mt-2">Confira a configuração do Supabase (URL/Anon Key) e as policies.</p>
    </section>`;
}

/* ====== datas ====== */
const ymd = d => d.toISOString().slice(0,10);
const firstDayOfMonth = (d)=> new Date(d.getFullYear(), d.getMonth(), 1);
const addMonths = (d,n)=> new Date(d.getFullYear(), d.getMonth()+n, d.getDate());

/* ====== auth e perfil ====== */
async function ensureAuth(){
  const { data:{ session } } = await sb.auth.getSession();
  if (!session?.user){ location.href = "./index.html"; return null; }
  return session.user;
}

async function getOrCreateProfile(user){
  // tenta buscar o perfil
  const q = await sb.from('profiles')
    .select('id, full_name, role')
    .eq('id', user.id)
    .maybeSingle();

  // se o PostgREST retornar erro (ex.: 400), propague com mensagem
  if (q.error) {
    throw new Error(`Falha ao consultar 'profiles': ${q.error.message || q.error.code || 'erro 400'}`);
  }

  if (q.data) return q.data; 

  const nome = user.email?.split('@')[0] || 'Usuário';
  const ins = await sb.from('profiles')
    .upsert({ id: user.id, full_name: nome, role: 'func' }, { onConflict: 'id' })
    .select()
    .single();

  if (ins.error) {
    throw new Error(`Falha ao criar perfil: ${ins.error.message || ins.error.code || 'erro desconhecido'}`);
  }
  return ins.data;
}

/* ====== consultas de pontos ====== */
async function sumPontosMes(user_id, refDate=new Date()){
  const ini = firstDayOfMonth(refDate);
  const prox = firstDayOfMonth(addMonths(refDate,1));
  const { data, error } = await sb.from('pontos')
    .select('quantidade')
    .eq('user_id', user_id)
    .gte('data', ymd(ini))
    .lt('data', ymd(prox));

  if (error){ console.error(error); return 0; }
  return (data||[]).reduce((s,r)=> s + (Number(r.quantidade)||0), 0);
}

async function mediaUltimos2Meses(user_id, refDate=new Date()){
  const m2ini = firstDayOfMonth(addMonths(refDate,-2));
  const m1ini = firstDayOfMonth(addMonths(refDate,-1));
  const mesIni = firstDayOfMonth(refDate);

  const q = async (a,b)=> {
    const { data } = await sb.from('pontos').select('quantidade')
      .eq('user_id', user_id).gte('data', ymd(a)).lt('data', ymd(b));
    return (data||[]).reduce((s,r)=> s + (Number(r.quantidade)||0), 0);
  };
  const somaM2 = await q(m2ini, m1ini);
  const somaM1 = await q(m1ini, mesIni);
  return (somaM1 + somaM2) / 2;
}

async function ultimosLancamentos(user_id, limit=20){
  const { data, error } = await sb.from('pontos')
    .select('id, data, quantidade, descricao, origem, autor_id')
    .eq('user_id', user_id)
    .order('data', { ascending:false })
    .order('id', { ascending:false })
    .limit(limit);
  if (error){ console.error(error); return []; }
  return data || [];
}

/* ====== horários (form único) ====== */
async function getHorario(user_id){
  const { data } = await sb.from('horarios')
    .select('id, chegada, almoco_saida, almoco_retorno, saida')
    .eq('user_id', user_id).maybeSingle();
  return data || null;
}

function showHorario(h){
  $('#box-horario-preenchido').classList.remove('hidden');
  $('#frm-horario').classList.add('hidden');
  $('#lista-horarios').innerHTML = `
    <li>🕘 Chegada: <strong>${h.chegada}</strong></li>
    <li>🍽️ Saída p/ almoço: <strong>${h.almoco_saida}</strong></li>
    <li>🔙 Retorno do almoço: <strong>${h.almoco_retorno}</strong></li>
    <li>🏁 Saída do expediente: <strong>${h.saida}</strong></li>
  `;
}

async function salvarHorario(user_id){
  $('#h-err').textContent = ''; $('#h-ok').textContent = '';
  const payload = {
    user_id,
    chegada: $('#h-chegada').value,
    almoco_saida: $('#h-alsai').value,
    almoco_retorno: $('#h-alret').value,
    saida: $('#h-saida').value
  };
  if (!payload.chegada || !payload.almoco_saida || !payload.almoco_retorno || !payload.saida){
    $('#h-err').textContent = 'Preencha todos os horários.';
    return;
  }
  const { error } = await sb.from('horarios').insert(payload);
  if (error){
    // se já existir (unique), só mostre como preenchido
    if (String(error.message).includes('duplicate key')){
      $('#h-ok').textContent = 'Horários já registrados.';
      showHorario(payload);
      return;
    }
    console.error(error);
    $('#h-err').textContent = error.message || 'Erro ao salvar.';
    return;
  }
  $('#h-ok').textContent = 'Horários salvos!';
  showHorario(payload);
}

/* ====== feedback ====== */
async function enviarFeedback(user_id){
  const t = $('#fb-texto').value.trim();
  if (!t){ $('#fb-msg').textContent = 'Escreva seu feedback.'; return; }
  const { error } = await sb.from('feedbacks').insert({ user_id, autor_id:user_id, texto:t });
  if (error){ console.error(error); $('#fb-msg').textContent = 'Erro ao enviar.'; return; }
  $('#fb-texto').value = '';
  $('#fb-msg').textContent = 'Enviado! ✅';
  setTimeout(()=> $('#fb-msg').textContent = '', 2500);
}

/* ====== render funcionário ====== */
function renderLancs(lista){
  if (!lista.length) return `<p class="muted">Sem lançamentos ainda.</p>`;
  return lista.map(r=>{
    const d = new Date(r.data);
    const q = Number(r.quantidade)||0;
    const sinal = q>=0 ? '+' : '−';
    const cor = q>=0 ? 'text-green-400' : 'text-red-400';
    return `
      <div class="py-3 flex items-start justify-between gap-3">
        <div>
          <div class="text-sm">${d.toLocaleDateString()} <span class="muted">•</span>
            <span class="${cor} font-semibold">${sinal}${Math.abs(q)}</span> pts
            ${r.origem ? `<span class="muted">• ${r.origem}</span>` : ''}
          </div>
          ${r.descricao ? `<div class="muted text-xs mt-0.5">${escapeHtml(r.descricao)}</div>` : ''}
        </div>
        <div class="muted text-xs">#${r.id}</div>
      </div>
    `;
  }).join('');
}

// pontos.js — troque por esta função
function escapeHtml(s = '') {
  const map = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  };
  return String(s).replace(/[&<>"']/g, ch => map[ch]);
}

async function loadFuncionario(user, profile){
  $('#sec-func').classList.remove('hidden');
  $('#userBox').textContent = `Olá, ${profile.full_name || user.email}`;

  // horários
  const h = await getHorario(user.id);
  if (h) showHorario(h);

  $('#frm-horario')?.addEventListener('submit', (e)=>{ e.preventDefault(); salvarHorario(user.id); });

  $('#frm-fb')?.addEventListener('submit', (e)=>{ e.preventDefault(); enviarFeedback(user.id); });

  // KPIs e lista
  const [mes, media2, lista] = await Promise.all([
    sumPontosMes(user.id),
    mediaUltimos2Meses(user.id),
    ultimosLancamentos(user.id, 20)
  ]);

  $('#kpi-mes').textContent = String(mes);
  $('#kpi-media2').textContent = isFinite(media2) ? media2.toFixed(1) : '0';
  $('#kpi-update').textContent = new Date().toLocaleString();
  $('#lista').innerHTML = renderLancs(lista);
  $('#list-count').textContent = `${lista.length} itens`;
}

/* ====== gerente ====== */
function openModal(html){
  const root = $('#modal-root');
  root.innerHTML = `
    <div class="fixed inset-0 bg-black/60 grid place-items-center p-4 z-50">
      <div class="card p-6 w-full max-w-lg relative">
        <button id="m-close" class="absolute right-3 top-3 text-white/70 hover:text-white">✕</button>
        <div>${html}</div>
      </div>
    </div>`;
  $('#m-close').onclick = ()=> root.innerHTML = '';
}

async function listarColabs(){
  // pega todos os perfis (o RLS deixa o gerente ver todos)
  const { data, error } = await sb.from('profiles').select('id, full_name, role').order('full_name');
  if (error){ console.error(error); return []; }
  return data || [];
}

async function totalMesGeral(){
  const ini = firstDayOfMonth(new Date());
  const prox = firstDayOfMonth(addMonths(new Date(),1));
  const { data } = await sb.from('pontos').select('quantidade,data').gte('data', ymd(ini)).lt('data', ymd(prox));
  return (data||[]).reduce((s,r)=> s + (Number(r.quantidade)||0), 0);
}

async function carregarDashboardGerente(user, profile){
  $('#sec-ger').classList.remove('hidden');
  $('#userBox').textContent = `Gerente: ${profile.full_name || user.email}`;

  const colabs = await listarColabs();
  $('#g-kpi-colabs').textContent = String(colabs.length);
  $('#g-kpi-total').textContent  = String(await totalMesGeral());

  // média geral (2 meses) = média das médias
  let somaMedias = 0;
  for (const c of colabs){
    somaMedias += await mediaUltimos2Meses(c.id);
  }
  $('#g-kpi-media').textContent = colabs.length ? (somaMedias/colabs.length).toFixed(1) : '0';

  // grid com cartões e ações
  const grid = $('#grid-colabs');
  grid.innerHTML = '';
  for (const c of colabs){
    const total = await sumPontosMes(c.id);
    const card = document.createElement('div');
    card.className = 'p-4 rounded-xl border border-[var(--border)] bg-[#141618]';
    card.innerHTML = `
      <div class="flex items-center justify-between">
        <div>
          <div class="text-base font-semibold">${escapeHtml(c.full_name || 'Sem nome')}</div>
          <div class="muted text-xs">${c.role === 'gerente' ? 'Gerente' : 'Colaborador'}</div>
        </div>
        <div class="text-2xl font-bold">${total}</div>
      </div>
      <div class="mt-4 flex gap-2">
        <button class="px-3 py-2 rounded bg-white text-black font-semibold" data-add="${c.id}">Atribuir</button>
        <button class="px-3 py-2 rounded border border-[var(--border)]" data-sub="${c.id}">Descontar</button>
        <button class="px-3 py-2 rounded border border-[var(--border)]" data-check="${c.id}">Checklist ✓</button>
      </div>
    `;
    grid.appendChild(card);
  }

  // listeners de ações (delegação)
  grid.addEventListener('click', (e)=>{
    const btn = e.target.closest('button');
    if (!btn) return;
    const uid = btn.dataset.add || btn.dataset.sub || btn.dataset.check;
    if (!uid) return;

    if (btn.dataset.add){
      openModal(`
        <h3 class="text-lg font-semibold mb-2">Atribuir pontos</h3>
        <form id="m-form">
          <label class="muted text-xs">Quantidade</label>
          <input id="m-qtd" type="number" min="1" class="w-full p-3 rounded bg-[#101315] border border-[var(--border)] mb-2" required>
          <label class="muted text-xs">Descrição</label>
          <input id="m-desc" class="w-full p-3 rounded bg-[#101315] border border-[var(--border)] mb-3" placeholder="Ex.: meta batida">
          <div class="flex justify-end gap-2">
            <button type="submit" class="px-4 py-2 rounded bg-white text-black font-semibold">Salvar</button>
          </div>
        </form>`);
      $('#m-form').onsubmit = async (ev)=>{
        ev.preventDefault();
        const qtd = Number($('#m-qtd').value||0);
        const desc = $('#m-desc').value.trim();
        if (qtd<=0) return;
        await sb.from('pontos').insert({
          user_id: uid,
          data: ymd(new Date()),
          quantidade: qtd,
          descricao: desc || null,
          origem: 'manual',
          autor_id: user.id
        });
        $('#modal-root').innerHTML = '';
        carregarDashboardGerente(user, profile);
      };
    }

    if (btn.dataset.sub){
      openModal(`
        <h3 class="text-lg font-semibold mb-2">Descontar pontos</h3>
        <form id="m-form">
          <label class="muted text-xs">Quantidade</label>
          <input id="m-qtd" type="number" min="1" class="w-full p-3 rounded bg-[#101315] border border-[var(--border)] mb-2" required>
          <label class="muted text-xs">Motivo (obrigatório)</label>
          <input id="m-desc" class="w-full p-3 rounded bg-[#101315] border border-[var(--border)] mb-3" placeholder="Ex.: atraso, falta, etc." required>
          <div class="flex justify-end gap-2">
            <button type="submit" class="px-4 py-2 rounded bg-white text-black font-semibold">Confirmar</button>
          </div>
        </form>`);
      $('#m-form').onsubmit = async (ev)=>{
        ev.preventDefault();
        const qtd = Number($('#m-qtd').value||0);
        const desc = $('#m-desc').value.trim();
        if (qtd<=0 || !desc) return;
        await sb.from('pontos').insert({
          user_id: uid,
          data: ymd(new Date()),
          quantidade: -Math.abs(qtd), // desconto
          descricao: desc,
          origem: 'manual',
          autor_id: user.id
        });
        $('#modal-root').innerHTML = '';
        carregarDashboardGerente(user, profile);
      };
    }

    if (btn.dataset.check){
      openModal(`
        <h3 class="text-lg font-semibold mb-2">Checklist concluída</h3>
        <form id="m-form">
          <label class="muted text-xs">Pontos</label>
          <input id="m-qtd" type="number" min="1" value="5" class="w-full p-3 rounded bg-[#101315] border border-[var(--border)] mb-2" required>
          <label class="muted text-xs">Descrição (opcional)</label>
          <input id="m-desc" class="w-full p-3 rounded bg-[#101315] border border-[var(--border)] mb-3" placeholder="Ex.: checklist de abertura/fechamento">
          <div class="flex justify-end gap-2">
            <button type="submit" class="px-4 py-2 rounded bg-white text-black font-semibold">Registrar</button>
          </div>
        </form>`);
      $('#m-form').onsubmit = async (ev)=>{
        ev.preventDefault();
        const qtd = Number($('#m-qtd').value||0);
        const desc = $('#m-desc').value.trim();
        if (qtd<=0) return;
        await sb.from('pontos').insert({
          user_id: uid,
          data: ymd(new Date()),
          quantidade: qtd,
          descricao: desc || 'Checklist concluída',
          origem: 'checklist',
          autor_id: user.id
        });
        $('#modal-root').innerHTML = '';
        carregarDashboardGerente(user, profile);
      };
    }
  });
}

/* ====== bootstrap ====== */
async function init(){
  try {
    const user = await ensureAuth();
    if (!user) return;

    $('#logoutBtn').addEventListener('click', async ()=>{
      await sb.auth.signOut();
      location.href = "./index.html?signedout=1";;
    });

    // garante perfil (com proteção de erro)
    const profile = await getOrCreateProfile(user);
    if (!profile) throw new Error("Perfil inexistente ou sem permissão de leitura.");

    if (profile.role === 'gerente') {
      await carregarDashboardGerente(user, profile);
    } else {
      await loadFuncionario(user, profile);
    }

    sb.auth.onAuthStateChange((_e, session)=>{ if (!session) location.href = "./index.html"; });
  } catch (e) {
    console.error(e);
    fatalUI(e?.message || e || 'Erro desconhecido ao iniciar a tela.');
  }
}
document.addEventListener('DOMContentLoaded', init);
