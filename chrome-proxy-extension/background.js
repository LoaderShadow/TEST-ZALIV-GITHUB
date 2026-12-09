const BYPASS_LIST = [
  "localhost",
  "127.0.0.1",
  "::1",
  "<local>"
];

let cached = {
  enabled: false,
  scheme: "http",
  host: "",
  port: 0,
  username: "",
  password: ""
};

chrome.storage.local.get(["proxy"], (data) => {
  if (data.proxy) {
    cached = { ...cached, ...data.proxy };
  }
  updateBadge();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.proxy) {
    cached = { ...cached, ...changes.proxy.newValue };
    updateBadge();
  }
});

chrome.webRequest.onAuthRequired.addListener(
  (details) => {
    if (!details.isProxy) {
      return {};
    }
    if (!cached.enabled || !cached.username) {
      return {};
    }
    return {
      authCredentials: {
        username: cached.username,
        password: cached.password || ""
      }
    };
  },
  { urls: ["<all_urls>"] },
  ["blocking"]
);

chrome.proxy.onProxyError.addListener((error) => {
  console.warn("Proxy error:", error);
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "parse") {
    try {
      sendResponse({ ok: true, proxy: parseProxyString(message.value) });
    } catch (error) {
      sendResponse({ ok: false, error: error.message || String(error) });
    }
    return false;
  }

  if (message.type === "apply") {
    applyProxy(message.proxy).then(sendResponse);
    return true;
  }

  if (message.type === "disable") {
    disableProxy().then(sendResponse);
    return true;
  }

  if (message.type === "status") {
    getStatus().then(sendResponse);
    return true;
  }

  sendResponse({ ok: false, error: "Unknown message" });
  return false;
});

function parseProxyString(raw) {
  const input = String(raw || "").trim();
  if (!input) {
    throw new Error("Пустая строка прокси");
  }

  let scheme = "http";
  let rest = input;

  const schemeMatch = rest.match(/^(socks5|socks4|https|http):\/\//i);
  if (schemeMatch) {
    scheme = schemeMatch[1].toLowerCase();
    rest = rest.slice(schemeMatch[0].length);
  }

  rest = rest.replace(/\/$/, "");

  if (rest.includes("@")) {
    const at = rest.lastIndexOf("@");
    const creds = rest.slice(0, at);
    const hostPort = rest.slice(at + 1);
    const colon = creds.indexOf(":");
    const username = colon === -1 ? creds : creds.slice(0, colon);
    const password = colon === -1 ? "" : creds.slice(colon + 1);
    const parsedHost = splitHostPort(hostPort);
    return {
      scheme,
      host: parsedHost.host,
      port: parsedHost.port,
      username,
      password
    };
  }

  const parts = rest.split(":");
  if (parts.length >= 4) {
    const password = parts.slice(3).join(":");
    return {
      scheme,
      host: parts[0],
      port: toPort(parts[1]),
      username: parts[2],
      password
    };
  }

  if (parts.length === 2) {
    return {
      scheme,
      host: parts[0],
      port: toPort(parts[1]),
      username: "",
      password: ""
    };
  }

  throw new Error("Не удалось разобрать строку. Пример: socks5://host:port:user:pass");
}

function splitHostPort(value) {
  const trimmed = String(value || "").trim();
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    if (end === -1) {
      throw new Error("Некорректный IPv6-хост");
    }
    const host = trimmed.slice(1, end);
    const portPart = trimmed.slice(end + 1).replace(/^:/, "");
    return { host, port: toPort(portPart) };
  }

  const colon = trimmed.lastIndexOf(":");
  if (colon === -1) {
    throw new Error("Не указан порт");
  }
  return {
    host: trimmed.slice(0, colon),
    port: toPort(trimmed.slice(colon + 1))
  };
}

function toPort(value) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Некорректный порт");
  }
  return port;
}

function normalizeProxy(input) {
  const scheme = String(input.scheme || "http").toLowerCase();
  const host = String(input.host || "").trim();
  const port = Number(input.port);
  const username = String(input.username || "");
  const password = String(input.password || "");
  const forceSocks = Boolean(input.forceSocks);

  if (!host) {
    throw new Error("Не указан хост");
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Некорректный порт");
  }

  const allowed = new Set(["http", "https", "socks4", "socks5"]);
  if (!allowed.has(scheme)) {
    throw new Error("Неподдерживаемый протокол");
  }

  let chromeScheme = scheme;
  let note = "";

  if ((scheme === "socks5" || scheme === "socks4") && username && !forceSocks) {
    chromeScheme = "http";
    note = "Chrome не умеет логин/пароль для SOCKS. Включён HTTP с теми же данными — так прокси обычно и работает в браузере.";
  }

  return {
    enabled: true,
    scheme: chromeScheme,
    originalScheme: scheme,
    host,
    port,
    username,
    password,
    forceSocks,
    note
  };
}

async function applyProxy(input) {
  try {
    const proxy = normalizeProxy(input);

    await chrome.proxy.settings.set({
      value: {
        mode: "fixed_servers",
        rules: {
          singleProxy: {
            scheme: proxy.scheme,
            host: proxy.host,
            port: proxy.port
          },
          bypassList: BYPASS_LIST
        }
      },
      scope: "regular"
    });

    cached = proxy;
    await chrome.storage.local.set({ proxy });
    await updateBadge();

    return { ok: true, proxy };
  } catch (error) {
    return { ok: false, error: error.message || String(error) };
  }
}

async function disableProxy() {
  try {
    await chrome.proxy.settings.clear({ scope: "regular" });
    cached = { ...cached, enabled: false };
    await chrome.storage.local.set({ proxy: cached });
    await updateBadge();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message || String(error) };
  }
}

async function getStatus() {
  const settings = await chrome.proxy.settings.get({});
  return {
    ok: true,
    enabled: Boolean(cached.enabled),
    proxy: cached,
    levelOfControl: settings.levelOfControl,
    chromeConfig: settings.value
  };
}

async function updateBadge() {
  if (cached.enabled && cached.host) {
    await chrome.action.setBadgeText({ text: "ON" });
    await chrome.action.setBadgeBackgroundColor({ color: "#16a34a" });
    await chrome.action.setTitle({
      title: `Proxy ON: ${cached.scheme}://${cached.host}:${cached.port}`
    });
    return;
  }

  await chrome.action.setBadgeText({ text: "" });
  await chrome.action.setTitle({ title: "Clean Proxy Switch" });
}
