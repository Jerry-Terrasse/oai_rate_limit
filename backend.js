// ==UserScript==
// @name         ChatGPT Rate Limit - Backend
// @namespace    http://terase.cn
// @license      MIT
// @version      6.0
// @description  A tool to know your ChatGPT Rate Limit.
// @author       Terrasse
// @match        https://chatgpt.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=chatgpt.com
// @grant        GM.xmlHttpRequest
// @grant        unsafeWindow
// @connect      oai-rl.terase.cn
// @connect      ip.sb
// @sandbox      DOM
// ==/UserScript==

(function() {
    'use strict';

const rateLimitEnabled = false;

var api_url;
var api_key;

if (rateLimitEnabled) {
    api_url = localStorage.getItem('oairl_api_url');
    api_key = localStorage.getItem('oairl_api_key');

    if (!api_url || !api_url.startsWith('https')) {
        api_url = prompt('Please enter [ChatGPT Rate Limit] API URL');
        localStorage.setItem('oairl_api_url', api_url);
    }

    if (!api_key || !/^[A-Za-z0-9]{32}$/.test(api_key)) {
        api_key = prompt('Please enter [ChatGPT Rate Limit] API Key (32 characters)');
        localStorage.setItem('oairl_api_key', api_key);
    }
}

function requestAPI(model, method, onload) {
    var api = `${api_url}?model=${model}`;
    GM.xmlHttpRequest({
        method: method,
        url: api,
        headers: {
            "Authorization": "Bearer " + api_key
        },
        onload: onload
    });
}

function updateStatus(model, opposite) {
    requestAPI(model, "GET", function(response) {
        if (response.status === 200) {
            // console.log("GET success: " + response.responseText);
            var remain = JSON.parse(response.responseText).remain;
            opposite.postMessage({ model: model, type: "status", remain: remain }, window.location.origin);
        } else {
            console.log(`GET Error: ${response.status} ${response.responseText}`, response);
        }
    });
}

function receiveMessage(event) { // Accept: type="put" or "get"
    if (event.origin !== window.location.origin) return;
    if (event.data.type !== "put" && event.data.type !== "get") return;
    // console.log('ISOLATED_WORLD 收到消息:', event.data);

    var msg = event.data;
    if (msg.type == "put") {
        requestAPI(msg.model, "PUT", function(response) {
            if (response.status === 200) {
                // console.log("PUT success: " + response.responseText);
                updateStatus(msg.model, event.source);
            } else {
                console.log(`PUT Error: ${response.status} ${response.responseText}`, response);
            }
        });
    } else if (msg.type == "get") {
        updateStatus(msg.model, event.source);
    } else {
        console.log(`Unknown message type from fontend: ${msg.type}, msg: ${msg}, event: ${event}`, event);
    }
}

if (rateLimitEnabled) {
    window.addEventListener('message', receiveMessage, false);
}

var resetKeyCounter = 0;
var lastClickTime = 0;
function resetKey() {
    var now = Date.now();
    if (now - lastClickTime > 1000) {
        resetKeyCounter = 0;
    }
    lastClickTime = now;

    if (++resetKeyCounter % 5) return; // click 5 times in quick succession
    if (!confirm('Are you sure to reset the API URL and Key?')) return;

    localStorage.removeItem('oairl_api_url');
    localStorage.removeItem('oairl_api_key');
    location.reload();
}

if (rateLimitEnabled) {
    window.addEventListener('click', function(event) {
      if (event.target && event.target.id == 'crl_bar') {
        resetKey();
      }
    });
}

// ================ Proxy Protect ================

function parseIPv4(ip) {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;

  let n = 0;
  for (const p of parts) {
    if (p === "" || !/^\d+$/.test(p)) return null;
    const v = Number(p);
    if (v < 0 || v > 255) return null;
    n = (n << 8) | v;
  }
  return n >>> 0;
}

function isIPv4InCIDR(ip, cidr) {
  const [baseStr, prefixStr] = cidr.split("/");
  if (!baseStr || prefixStr == null) return false;

  const base = parseIPv4(baseStr);
  const addr = parseIPv4(ip);
  const prefix = Number(prefixStr);

  if (base == null || addr == null) return false;
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;

  const mask = prefix === 0 ? 0 : ((0xffffffff << (32 - prefix)) >>> 0);
  return ((addr & mask) >>> 0) === ((base & mask) >>> 0);
}

const allowedCIDR = [
    '47.148.0.0/16',
    '47.159.0.0/16',
];
const overlayId = 'crl_ip_warning_overlay';
const overlayReadySelector = '#crl_bar';
var current_ip = '';
var pending_overlay_ip = '';
var overlay_ready_observer = null;

function checkAllowed(ip) {
    for (const cidr of allowedCIDR) {
        if (isIPv4InCIDR(ip, cidr)) {
            return true;
        }
    }
    return false;
}

function isOverlayReady() {
    return !!document.body && (
        !rateLimitEnabled || !!document.querySelector(overlayReadySelector)
    );
}

function stopOverlayReadyObserver() {
    if (overlay_ready_observer) {
        overlay_ready_observer.disconnect();
        overlay_ready_observer = null;
    }
}

function flushPendingIPWarningOverlay() {
    if (!pending_overlay_ip) {
        return;
    }
    const ip = pending_overlay_ip;
    pending_overlay_ip = '';
    showIPWarningOverlay(ip);
}

function queueIPWarningOverlay(ip) {
    pending_overlay_ip = ip;
    if (isOverlayReady()) {
        flushPendingIPWarningOverlay();
        return;
    }
    if (overlay_ready_observer || !document.documentElement) {
        return;
    }
    overlay_ready_observer = new MutationObserver(function() {
        if (!isOverlayReady()) {
            return;
        }
        stopOverlayReadyObserver();
        flushPendingIPWarningOverlay();
    });
    overlay_ready_observer.observe(document.documentElement, { childList: true, subtree: true });
}

function removeIPWarningOverlay() {
    pending_overlay_ip = '';
    stopOverlayReadyObserver();
    const overlay = document.getElementById(overlayId);
    if (overlay) {
        overlay.remove();
    }
}

function showIPWarningOverlay(ip) {
    if (!isOverlayReady()) {
        queueIPWarningOverlay(ip);
        return;
    }
    if (document.getElementById(overlayId)) {
        return;
    }

    const host = document.createElement('div');
    host.id = overlayId;
    document.body.appendChild(host);

    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = renderIPWarningOverlay(ip);

    const button = shadow.querySelector('button');
    let remain = 5;
    const timer = setInterval(function() {
        remain -= 1;
        if (remain > 0) {
            button.textContent = `I understand the risks and wish to continue. (${remain}s)`;
            return;
        }
        clearInterval(timer);
        button.disabled = false;
        button.textContent = 'I understand the risks and wish to continue.';
    }, 1000);

    button.addEventListener('click', function() {
        if (button.disabled) {
            return;
        }
        clearInterval(timer);
        host.remove();
    });
}

function checkIP() {
    GM.xmlHttpRequest({
        url: 'https://api.ip.sb/ip',
        onload: function(response) {
            current_ip = response.responseText.trim();
            var is_allowed = checkAllowed(current_ip);
            if (!is_allowed) {
                console.log(`IP ${current_ip} is not allowed`);
                showIPWarningOverlay(current_ip);
                return;
            }
            removeIPWarningOverlay();
            console.log(`IP ${current_ip} is allowed`);
        }
    });
}

checkIP();
setInterval(checkIP, 60000); // 1min

function renderIPWarningOverlay(ip) {
    return `
        <style>
            :host {
                all: initial;
            }
            .overlay {
                position: fixed;
                inset: 0;
                z-index: 2147483647;
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 24px;
                background: rgba(120, 20, 20, 0.32);
                backdrop-filter: blur(18px) saturate(140%);
                -webkit-backdrop-filter: blur(18px) saturate(140%);
                font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
            }
            .panel {
                width: min(560px, calc(100vw - 32px));
                border: 1px solid rgba(255, 255, 255, 0.18);
                border-radius: 24px;
                padding: 28px 28px 22px;
                color: #fff7f7;
                background: linear-gradient(180deg, rgba(120, 0, 0, 0.78), rgba(62, 0, 0, 0.82));
                box-shadow: 0 24px 80px rgba(32, 0, 0, 0.45);
            }
            .title {
                margin: 0 0 12px;
                font-size: 30px;
                font-weight: 800;
                line-height: 1.1;
                letter-spacing: 0.02em;
                text-transform: uppercase;
            }
            .body {
                margin: 0;
                color: rgba(255, 240, 240, 0.92);
                font-size: 15px;
                line-height: 1.65;
            }
            .ip {
                display: inline-flex;
                margin-top: 14px;
                padding: 6px 10px;
                border-radius: 999px;
                background: rgba(255, 255, 255, 0.12);
                color: #fff;
                font-size: 13px;
                font-weight: 600;
                letter-spacing: 0.02em;
            }
            .actions {
                margin-top: 24px;
                display: flex;
                justify-content: flex-end;
            }
            button {
                border: 0;
                padding: 0;
                background: transparent;
                color: rgba(255, 84, 84, 0.96);
                font-size: 14px;
                font-weight: 600;
                line-height: 1.5;
                cursor: pointer;
                text-decoration: underline;
                text-decoration-color: rgba(255, 84, 84, 0.5);
                text-underline-offset: 3px;
                transition: color 0.18s ease, opacity 0.18s ease;
            }
            button:disabled {
                opacity: 0.42;
                cursor: not-allowed;
                text-decoration: none;
            }
            button:not(:disabled):hover {
                color: rgba(255, 120, 120, 1);
            }
        </style>
        <div class="overlay">
            <div class="panel" role="alertdialog" aria-modal="true" aria-labelledby="crl-ip-title">
                <h1 id="crl-ip-title" class="title">Network Warning</h1>
                <p class="body">Your current IP address is not recommended. Please check your network configuration before continuing.</p>
                <div class="ip">Current IP: ${ip}</div>
                <div class="actions">
                    <button type="button" disabled>I understand the risks and wish to continue. (5s)</button>
                </div>
            </div>
        </div>
    `;
}

})();
