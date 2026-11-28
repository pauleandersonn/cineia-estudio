/**
 * Proxy de IA do Studio de Produção Cinematográfica com IA.
 *
 * A chave fica SÓ nas variáveis de ambiente do Netlify — o navegador nunca a vê.
 * Qualquer visitante do site pode usar a IA enquanto houver cota.
 *
 * Variáveis de ambiente:
 *   AI_PROVIDER  gemini (padrão) | openai | openrouter | zai | compatible
 *   AI_API_KEY   chave do provedor (aceita também GEMINI_API_KEY / OPENAI_API_KEY / OPENROUTER_API_KEY)
 *   AI_MODEL     opcional (padrão por provedor)
 *   AI_MODEL_FALLBACK  modelo mais leve usado quando o principal demora ou falha
 *   AI_TIMEOUT_MS      tempo máximo por tentativa (padrão 12000)
 *   AI_BASE_URL  opcional, para provider=compatible ou endpoint próprio
 */

const PROVIDERS = {
  gemini: { base: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-1.5-flash' },
  openai: { base: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  openrouter: { base: 'https://openrouter.ai/api/v1', model: 'google/gemini-2.0-flash-001' },
  zai: { base: 'https://api.z.ai/api/paas/v4', model: 'glm-4-flash' },
  compatible: { base: '', model: '' },
  router9: { base: 'http://127.0.0.1:20128/v1', model: 'auto' }
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8'
};

// Limite simples por instância da função (best-effort, não é cota global).
const WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS = 40;
const hits = new Map();

function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < WINDOW_MS);
  if (list.length >= MAX_REQUESTS) {
    hits.set(ip, list);
    return true;
  }
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 500) {
    for (const [key, times] of hits) {
      if (!times.some(t => now - t < WINDOW_MS)) hits.delete(key);
    }
  }
  return false;
}

function reply(statusCode, payload) {
  return { statusCode, headers: CORS, body: JSON.stringify(payload) };
}

function upstreamError(status, detail) {
  if (status === 401 || status === 403) return reply(502, { error: 'A chave configurada no servidor foi recusada pelo provedor.' });
  if (status === 429) return reply(429, { error: 'Limite de uso do provedor atingido. Tente em alguns segundos.' });
  if (status === 400) return reply(400, { error: 'O provedor recusou o pedido' + (detail ? ': ' + detail : '.') });
  return reply(502, { error: 'Erro ' + status + ' no provedor' + (detail ? ': ' + detail : '.') });
}

const TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS || 12000);
const MAX_TOKENS = Number(process.env.AI_MAX_TOKENS || 1600);

// O timeout é obrigatório: a Function do Netlify morre em 30s, e o Gemini
// às vezes responde em 5s e às vezes em 50s para o mesmo pedido.
async function fetchWithTimeout(url, options, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, Object.assign({}, options, { signal: controller.signal }));
  } finally {
    clearTimeout(timer);
  }
}

function timeoutError(err) {
  const isAbort = err && (err.name === 'AbortError' || err.name === 'TimeoutError');
  return { error: isAbort ? 'Tempo esgotado no provedor.' : String((err && err.message) || err), status: isAbort ? 504 : 0 };
}

async function callGemini({ base, key, model, system, user, json, temperature }) {
  const url = base + '/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);
  let res;
  try {
    res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: {
          temperature,
          maxOutputTokens: MAX_TOKENS,
          responseMimeType: json ? 'application/json' : 'text/plain',
          // Sem raciocínio interno: a resposta é texto criativo curto, e o
          // "thinking" só adiciona latência em cima do limite de 30s.
          thinkingConfig: { thinkingBudget: 0 }
        }
      })
    }, TIMEOUT_MS);
  } catch (err) {
    return timeoutError(err);
  }
  if (!res.ok) return { error: await res.text(), status: res.status };
  const data = await res.json();
  const cand = (data.candidates || [])[0];
  const text = cand && cand.content && cand.content.parts
    ? cand.content.parts.map(p => p.text || '').join('')
    : '';
  return { text };
}

async function callOpenAiCompatible({ base, key, model, system, user, temperature }) {
  let res;
  try {
    res = await fetchWithTimeout(base.replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({
        model,
        temperature,
        max_tokens: MAX_TOKENS,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user }
        ]
      })
    }, TIMEOUT_MS);
  } catch (err) {
    return timeoutError(err);
  }
  if (!res.ok) return { error: await res.text(), status: res.status };
  const data = await res.json();
  const content = ((data.choices || [])[0] || {}).message;
  return { text: content ? content.content : '' };
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Método não permitido. Use POST.' });

  const ip = (event.headers && (event.headers['x-nf-client-connection-ip'] || event.headers['client-ip'])) || 'desconhecido';
  if (rateLimited(ip)) {
    return reply(429, { error: 'Muitos pedidos deste dispositivo. Aguarde alguns minutos.' });
  }

  let payload;
  try {
    const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : (event.body || '');
    payload = JSON.parse(raw);
  } catch (e) {
    return reply(400, { error: 'JSON inválido no corpo da requisição.' });
  }

  const { system = '', user = '', json = false, temperature = 0.7 } = payload;
  if (!user || !user.trim()) return reply(400, { error: 'Campo "user" obrigatório.' });

  const provider = (process.env.AI_PROVIDER || 'gemini').toLowerCase();
  const p = PROVIDERS[provider];
  if (!p) return reply(500, { error: 'Provedor desconhecido: ' + provider });

  // Chave: AI_API_KEY ou específica do provedor
  const key = process.env.AI_API_KEY
    || process.env.GEMINI_API_KEY
    || process.env.OPENAI_API_KEY
    || process.env.OPENROUTER_API_KEY
    || process.env.ZAI_API_KEY
    || '';
  if (!key && provider !== 'router9') return reply(500, { error: 'Chave de API não configurada no servidor.' });

  const base = process.env.AI_BASE_URL || p.base;
  const modelPrimary = process.env.AI_MODEL || p.model;
  const modelFallback = process.env.AI_MODEL_FALLBACK || (provider === 'gemini' ? 'gemini-1.5-flash-8b' : '');

  const models = [modelPrimary];
  if (modelFallback && modelFallback !== modelPrimary) models.push(modelFallback);

  const isRouter9 = provider === 'router9';

  function retriable(status) {
    return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
  }

  let result = { error: 'Nenhum modelo tentou.' };
  for (let i = 0; i < models.length; i++) {
    if (provider === 'gemini') {
      result = await callGemini({ base, key, model: models[i], system, user, json, temperature });
    } else if (isRouter9) {
      // 9router local via Netlify Function proxy (sem chave, OpenAI-compatível)
      result = await callOpenAiCompatible({ base, key: '', model: models[i], system, user, temperature });
    } else {
      result = await callOpenAiCompatible({ base, key, model: models[i], system, user, temperature });
    }
    if (result.error === undefined) break;
    if (!retriable(result.status) || i === models.length - 1) break;
  }

  if (result.error !== undefined) {
    let detail = result.error;
    try {
      const parsed = JSON.parse(detail);
      detail = (parsed.error && (parsed.error.message || parsed.error)) || detail;
    } catch (e) { /* texto puro */ }
    return upstreamError(result.status, String(detail).slice(0, 300));
  }

  const text = (result.text || '').trim();
  if (!text) return reply(502, { error: 'O provedor não retornou texto (possível bloqueio de conteúdo).' });
  return reply(200, { text });
};