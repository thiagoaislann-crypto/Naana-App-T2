// js/login.js
import { sb, norm, friendlyErrorUI } from "./supa.js";

const qs = (s, r = document) => r.querySelector(s);

/* ───────────────── helpers p/ evitar "bounce" ───────────────── */

function shouldSkipRedirect() {
  const u = new URL(location.href);
  return u.searchParams.has("noredirect") || u.searchParams.has("signedout");
}

function clearRedirectFlags() {
  const u = new URL(location.href);
  let changed = false;
  if (u.searchParams.delete("noredirect")) changed = true;
  if (u.searchParams.delete("signedout")) changed = true;
  if (changed) history.replaceState({}, document.title, u.toString());
}

/* ───────────────── UI ───────────────── */

function setupPasswordToggle() {
  const input = qs("#login-pass");
  const btn = qs("#toggle-pass");
  if (!input || !btn) return;
  btn.addEventListener("click", () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    btn.setAttribute("aria-pressed", String(show));
    btn.setAttribute("aria-label", show ? "Ocultar senha" : "Mostrar senha");
  });
}

function openModal(content = "") {
  const root = qs("#modal-root");
  root.innerHTML = "";
  const overlay = document.createElement("div");
  overlay.className = "fixed inset-0 bg-black/60 grid place-items-center p-4 z-50";
  const card = document.createElement("div");
  card.className = "card w-full max-w-lg p-6 relative anim-in";
  const btn = document.createElement("button");
  btn.id = "modal-close";
  btn.className = "absolute right-3 top-3 text-white/70 hover:text-white";
  btn.textContent = "✕";
  btn.addEventListener("click", () => {
    root.innerHTML = "";
  });
  const contentHost = document.createElement("div");
  contentHost.innerHTML = content;
  card.appendChild(btn);
  card.appendChild(contentHost);
  overlay.appendChild(card);
  root.appendChild(overlay);
}

/* ───────────────── similaridade (como no seu) ───────────────── */

function jaroWinkler(a, b) {
  a = String(a);
  b = String(b);
  if (!a.length && !b.length) return 1;
  const matchDist = Math.floor(Math.max(a.length, b.length) / 2) - 1;
  const aMatches = new Array(a.length).fill(false);
  const bMatches = new Array(b.length).fill(false);
  let matches = 0,
    transpositions = 0;
  for (let i = 0; i < a.length; i++) {
    const start = Math.max(0, i - matchDist);
    const end = Math.min(i + matchDist + 1, b.length);
    for (let j = start; j < end; j++) {
      if (bMatches[j]) continue;
      if (a[i] !== b[j]) continue;
      aMatches[i] = true;
      bMatches[j] = true;
      matches++;
      break;
    }
  }
  if (!matches) return 0;
  let k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aMatches[i]) continue;
    while (!bMatches[k]) k++;
    if (a[i] !== b[k]) transpositions++;
    k++;
  }
  transpositions /= 2;
  const jaro =
    (matches / a.length +
      matches / b.length +
      (matches - transpositions) / matches) /
    3;
  let prefix = 0;
  for (
    let i = 0;
    i < Math.min(4, a.length, b.length) && a[i] === b[i];
    i++
  )
    prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

async function advancedUsernameLookup(input) {
  const raw = norm(input);
  if (!raw) return null;
  if (raw.length < 3) return { needMore: true };

  // 1) Exato
  let { data: exactList } = await sb
    .from("profiles")
    .select("username,email")
    .ilike("username", raw);
  if (Array.isArray(exactList) && exactList.length) {
    const u = exactList[0];
    return { email: u.email, username: u.username, candidates: [{ u: u.username, score: 1 }] };
  }

  // 2) Similaridade
  let { data: wideList } = await sb
    .from("profiles")
    .select("username,email")
    .ilike("username", `%${raw}%`)
    .limit(15);

  if (!Array.isArray(wideList) || !wideList.length) return { none: true };

  const scored = wideList
    .map((r) => ({ rec: r, score: jaroWinkler(norm(r.username), raw) }))
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  if (best.score >= 0.92) {
    return {
      email: best.rec.email,
      username: best.rec.username,
      candidates: scored.slice(0, 5).map((s) => ({ u: s.rec.username, score: s.score })),
    };
  } else if (best.score >= 0.7) {
    return { suggest: scored.slice(0, 5).map((s) => s.rec.username) };
  } else {
    return { needMore: true };
  }
}

/* ───────────────── fluxos ───────────────── */

function openForgot() {
  openModal(`
    <h3 class="text-lg font-semibold mb-1">Esqueci minha senha</h3>
    <p class="text-sm text-[var(--muted)] mb-3">Digite seu e-mail cadastrado para enviarmos o link de redefinição.</p>
    <form id="reset-form" class="space-y-3">
      <input id="reset-email" type="email" placeholder="voce@exemplo.com"
        class="w-full p-3.5 rounded-md bg-[#101315] border border-[var(--border)] text-white outline-none" required />
      <p id="reset-err" class="text-red-400 text-sm h-5"></p>
      <div class="flex justify-end gap-2">
        <button type="button" id="cancel-reset" class="px-4 py-2 rounded-lg bg-transparent border border-[var(--border)]">Cancelar</button>
        <button type="submit" class="px-4 py-2 rounded-lg bg-white text-black font-semibold btn">Enviar link</button>
      </div>
    </form>`);
  qs("#cancel-reset").onclick = () => (qs("#modal-root").innerHTML = "");
  qs("#reset-form").onsubmit = async (e) => {
    e.preventDefault();
    const email = qs("#reset-email").value.trim();
    const { error } = await sb.auth.resetPasswordForEmail(email, {
      redirectTo: `${location.origin}/index.html`,
    });
    qs("#reset-err").textContent = error
      ? error.message || "Erro ao enviar o e-mail."
      : "Enviado! Verifique sua caixa de entrada.";
  };
}

async function doLogin() {
  const nameOrEmail = qs("#login-name")?.value.trim();
  const pass = qs("#login-pass")?.value;
  const errEl = qs("#login-err");
  if (errEl) errEl.textContent = "";

  if (!nameOrEmail) {
    if (errEl) errEl.textContent = "Informe seu login.";
    return;
  }
  if (!pass) {
    if (errEl) errEl.textContent = "Informe sua senha.";
    return;
  }

  let email = null;
  if (nameOrEmail.includes("@")) {
    email = nameOrEmail;
  } else {
    const adv = await advancedUsernameLookup(nameOrEmail);
    if (!adv) {
      if (errEl) errEl.textContent = "[CÓDIGO] Falha na busca.";
      return;
    }
    if (adv.needMore) {
      if (errEl) errEl.textContent =
        "[LOGIN] Digite mais caracteres do seu login para localizar com segurança.";
      return;
    }
    if (adv.none) {
      if (errEl) errEl.textContent =
        "[LOGIN] Nenhuma característica do seu login foi encontrada. Verifique a digitação.";
      return;
    }
    if (adv.suggest && errEl) {
      errEl.innerHTML =
        "[LOGIN] Você quis dizer: " +
        adv.suggest.map((s) => `<button class="underline ml-1" data-sugg="${s}">${s}</button>`).join(" ") +
        "?";
      errEl.querySelectorAll("[data-sugg]").forEach((btn) => {
        btn.onclick = () => {
          const inp = qs("#login-name");
          if (inp) inp.value = btn.dataset.sugg;
          errEl.textContent = "";
        };
      });
      return;
    }
    if (adv.email) {
      email = adv.email;
      try {
        localStorage.setItem("__last_username_found", adv.username);
      } catch (_e) {}
    }
  }

  const { error } = await sb.auth.signInWithPassword({ email, password: pass });
  if (error) {
    const hadUsername = !!localStorage.getItem("__last_username_found");
    if (
      hadUsername &&
      /invalid login credentials|email not confirmed|user not found/i.test(error.message)
    ) {
      if (errEl) errEl.textContent =
        "Seu login não está liberado! Entre em contato um administrador!";
      return;
    }
    if (errEl) errEl.textContent = "[SENHA] " + (error.message || "Credenciais inválidas.");
    return;
  }
  localStorage.removeItem("__last_username_found");

  // Redireciona sem manter a página de login no histórico (evita voltar para cá)
  location.replace("./pontos.html");
}

async function bootstrap() {
  try {
    // Se já estiver logado e NÃO veio explicitamente de 'voltar/sair', manda direto
    const {
      data: { session },
    } = await sb.auth.getSession();

    if (session?.user && !shouldSkipRedirect()) {
      location.replace("./pontos.html");
      return;
    }

    // Se veio com flags (?noredirect=1 ou ?signedout=1), limpa a URL e mostra aviso
if (shouldSkipRedirect()) {
  const msg = qs("#login-err");

  // Lê e remove o parâmetro ?signedout=1 da URL (consome a flag)
  const params = new URLSearchParams(location.search);
  const justSignedOut = params.get("signedout") === "1";
  if (justSignedOut) {
    params.delete("signedout");
    const newSearch = params.toString();
    const newUrl =
      location.pathname + (newSearch ? `?${newSearch}` : "") + location.hash;
    history.replaceState(null, "", newUrl);
  }

  if (justSignedOut && msg) {
    msg.textContent = "Você saiu da sua conta com sucesso.";
    msg.style.color = "lightgreen";
    setTimeout(() => {
      msg.textContent = "";
      msg.style.color = "";
    }, 3000);
  }

  clearRedirectFlags();
}



    setupPasswordToggle();

    // Form/btn de login
    qs("#btn-login")?.addEventListener("click", doLogin);
    const form = qs("#login-form");
    form?.addEventListener("submit", (e) => {
      e.preventDefault();
      doLogin();
    });

    // Esqueci a senha
    qs("#btn-forgot")?.addEventListener("click", openForgot);
  } catch (e) {
    console.error(e);
    friendlyErrorUI(
      "Houve um erro ao iniciar a aplicação: " + (e?.message || "erro desconhecido")
    );
  }
}

document.addEventListener("DOMContentLoaded", bootstrap);
