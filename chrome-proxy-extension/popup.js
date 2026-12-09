const els = {
  raw: document.getElementById("raw"),
  parse: document.getElementById("parse"),
  scheme: document.getElementById("scheme"),
  host: document.getElementById("host"),
  port: document.getElementById("port"),
  username: document.getElementById("username"),
  password: document.getElementById("password"),
  forceSocks: document.getElementById("forceSocks"),
  enable: document.getElementById("enable"),
  disable: document.getElementById("disable"),
  status: document.getElementById("status"),
  note: document.getElementById("note"),
  badge: document.getElementById("badge"),
  ip: document.getElementById("ip"),
  checkIp: document.getElementById("checkIp")
};

init();

els.parse.addEventListener("click", () => parseRaw());
els.enable.addEventListener("click", () => enableProxy());
els.disable.addEventListener("click", () => disableProxy());
els.checkIp.addEventListener("click", () => checkIp());
els.raw.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    parseRaw();
  }
});

async function init() {
  const stored = await chrome.storage.local.get(["proxy", "raw"]);
  if (stored.raw) {
    els.raw.value = stored.raw;
  }
  if (stored.proxy) {
    fillForm(stored.proxy);
    setUi(stored.proxy.enabled, stored.proxy);
  }
}

function fillForm(proxy) {
  els.scheme.value = proxy.originalScheme || proxy.scheme || "http";
  els.host.value = proxy.host || "";
  els.port.value = proxy.port || "";
  els.username.value = proxy.username || "";
  els.password.value = proxy.password || "";
  els.forceSocks.checked = Boolean(proxy.forceSocks);
}

function readForm() {
  return {
    scheme: els.scheme.value,
    host: els.host.value.trim(),
    port: Number(els.port.value),
    username: els.username.value,
    password: els.password.value,
    forceSocks: els.forceSocks.checked
  };
}

async function parseRaw() {
  const value = els.raw.value.trim();
  if (!value) {
    setError("Вставьте строку прокси");
    return;
  }

  const result = await chrome.runtime.sendMessage({ type: "parse", value });
  if (!result?.ok) {
    setError(result?.error || "Не удалось разобрать строку");
    return;
  }

  fillForm(result.proxy);
  await chrome.storage.local.set({ raw: value });
  setStatus("Строка разобрана. Нажмите «Включить».", false);
}

async function enableProxy() {
  if (els.raw.value.trim()) {
    await parseRaw();
    if (!els.host.value.trim() || !els.port.value) {
      return;
    }
  }

  const result = await chrome.runtime.sendMessage({
    type: "apply",
    proxy: readForm()
  });

  if (!result?.ok) {
    setError(result?.error || "Не удалось включить прокси");
    return;
  }

  if (els.raw.value.trim()) {
    await chrome.storage.local.set({ raw: els.raw.value.trim() });
  }

  fillForm(result.proxy);
  setUi(true, result.proxy);
}

async function disableProxy() {
  const result = await chrome.runtime.sendMessage({ type: "disable" });
  if (!result?.ok) {
    setError(result?.error || "Не удалось выключить прокси");
    return;
  }
  setUi(false);
}

function setUi(enabled, proxy) {
  els.badge.textContent = enabled ? "вкл" : "выкл";
  els.badge.className = `badge ${enabled ? "on" : "off"}`;

  if (enabled && proxy) {
    setStatus(`Активен: ${proxy.scheme}://${proxy.host}:${proxy.port}`, false);
    if (proxy.note) {
      els.note.hidden = false;
      els.note.textContent = proxy.note;
    } else {
      els.note.hidden = true;
    }
    return;
  }

  els.note.hidden = true;
  setStatus("Прокси выключен", false);
}

function setStatus(text, isError) {
  els.status.textContent = text;
  els.status.className = isError ? "error" : "";
}

function setError(text) {
  setStatus(text, true);
}

async function checkIp() {
  els.ip.textContent = "IP: проверка...";
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const response = await fetch("https://api.ipify.org?format=json", {
      cache: "no-store",
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!response.ok) {
      throw new Error("HTTP " + response.status);
    }
    const data = await response.json();
    els.ip.textContent = "IP: " + (data.ip || "неизвестно");
  } catch (error) {
    els.ip.textContent = "IP: ошибка (" + (error.message || "сеть") + ")";
  }
}
