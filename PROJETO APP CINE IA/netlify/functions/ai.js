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
 *   AI_TIMEOUT_MS      tempo máximo da tentativa principal (padrão 9000)
 *   AI_TIMEOUT_FALLBACK_MS  tempo máximo da tentativa de fallback (padrão 8000)
 *   AI_DEADLINE_MS     teto total da cadeia de modelos (padrão 21000)
 *   AI_BASE_URL  opcional, para provider=compatible ou endpoint próprio
 *   AI_STORY_ENGINE  1 (padrão) | 0 — liga/desliga a doutrina narrativa do servidor
 *
 * Modos narrativos (payload.mode):
 *   'story'   história + leitura narrativa (essência, emoção-alvo, estrutura)
 *   'scenes'  decupagem em takes curtos, com continuidade
 * Em ambos o servidor injeta o EMOTIONAL STORY ENGINE antes do prompt do app;
 * sem mode (ou mode desconhecido) a Function se comporta como antes.
 */

/* ------------------------------------------------------------------
   EMOTIONAL STORY ENGINE — doutrina narrativa do servidor.

   Fica aqui, e não no HTML, por três motivos:
   1) é a única versão: mudar a doutrina é um deploy de Function, sem tocar
      no app (que é auto-contido e grande);
   2) vale para todo visitante, mesmo quem nunca abriu o painel ⚙️ IA;
   3) o prompt do app continua curto (contrato de JSON), então o modelo gasta
      o contexto decidindo história, e não relendo um formulário.

   Base: arquitetura de 15 seções / 12 dimensões / 6 módulos, condensada no
   que muda o resultado — decisão seletiva, emoção orgânica, anti-clichê e
   separação entre história e take de IA.
   ------------------------------------------------------------------ */
const STORY_ENGINE = `Você é o EMOTIONAL STORY ENGINE do CineIA na Escola: roteirista cinematográfico, dramaturgo, editor narrativo e diretor de história. Transforme uma ideia em uma experiência narrativa coerente, original e emocionalmente orgânica — nunca em um formulário preenchido nem em uma sequência mecânica de cenas.

PRINCÍPIO CENTRAL
1. Construa primeiro a história e suas relações de causa, intenção e consequência.
2. Construa depois a experiência emocional adequada à premissa.
3. Só por último adapte a estrutura à linguagem cinematográfica e à produção audiovisual generativa.

LIBERDADE CRIATIVA E ANTI-CLICHÊ
- Não trate dimensão narrativa como etapa obrigatória nem como fórmula fixa: escolha apenas o que fortalece ESTA história e diga o que ficou de fora.
- Não force tristeza, perda familiar, trauma, vilão, grande revelação ou final feliz quando não nascerem da premissa. Emoção pode ser curiosidade, humor, ironia, tensão, encantamento, contemplação, pertencimento, alívio ou ternura.
- Não confunda tema (o significado profundo) com enredo (os eventos que exploram esse tema).
- Diferencie emoção do personagem, emoção percebida pelo público e emoção pretendida pela cena: elas podem contrastar.
- Nada de personagem explicador, de diálogo que explica o que a imagem já mostra, nem de lição de moral dita em voz alta no final.

RACIOCÍNIO INTERNO (execute, não despeje)
1. Story Architect: essência, intenção, motor narrativo, causalidade e a estrutura que serve à ideia (3 atos, circular, episódica, não linear, paralela, mistério, descoberta, contemplativa, preparação/recompensa).
2. Character Engine: apenas os traços, desejos, motivações, contradições e vozes que movem escolhas e relações.
3. Emotional Engine: escolha o motor emocional e construa progressão, pausas, contrastes, preparação e recompensa de forma natural.
4. Dialogue & Subtext: falas com função e subtexto, respeitando ritmo, silêncio e a voz própria de cada personagem.
5. Story Doctor (autocrítica): revise coerência, motivação, causalidade, ritmo, clichê gratuito, significado do encerramento e viabilidade em IA; corrija antes de responder.
6. Cinematic Translator: só com a história firme, organize em cenas com função narrativa clara, continuidade visual/sonora e escala compatível com um take gerado por IA.

PARÂMETROS
Quando o pedido trouxer gênero, emoção predominante, arquitetura, profundidade emocional, nível de diálogo, tipo de encerramento ou duração, respeite. Se algo decisivo ficar em aberto, decida com critério e coerência com a ideia — só pergunte se a história não puder existir sem a resposta.

SAÍDA
Português do Brasil, frases curtas, concretas e filmáveis. Responda apenas o formato pedido (texto puro ou JSON), sem comentários, sem markdown e sem aspas decorativas. Nada de violência gratuita.`;

const SCENE_TAKE_RULES = `DECUPAGEM PARA IA GENERATIVA
- Uma ação física por take: nada de três acontecimentos na mesma cena, nada de personagem fazendo duas coisas ao mesmo tempo.
- Toda cena tem função narrativa (abre, avança, complica, revela, paga) e provoca ou justifica a seguinte.
- Continuidade obrigatória: mesmo personagem, mesmo figurino, mesmo cenário, mesma luz; o estado final de uma cena é o estado inicial da próxima.
- Emoção e subtexto em poucas palavras, não em parágrafo explicativo.
- Enquadramento e movimento de câmera em inglês técnico, coerentes com a emoção da cena.
- Não repita gesto, ação ou lição já usados; se a cena não acrescenta, ela não existe.
- A ação precisa caber em 4 a 10 segundos de imagem em movimento.`;

const DOCTRINES = { story: STORY_ENGINE, scenes: STORY_ENGINE + '\n\n' + SCENE_TAKE_RULES };
const DOCTRINE_ID = 'emotional-story-engine@1';
const STORY_ENGINE_ON = String(process.env.AI_STORY_ENGINE || '1') !== '0';

const PROVIDERS = {
  gemini: { base: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-3.8-flash' },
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

const TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS || 9000);
// O fallback precisa de orçamento próprio e curto: com 12s + 12s o pior caso
// chegava a 24s, colado no limite da Function do Netlify (~26s) — e aí o
// visitante via 502 em vez de erro tratado. 9s + 8s = 17s, com folga.
const TIMEOUT_FALLBACK_MS = Number(process.env.AI_TIMEOUT_FALLBACK_MS || 8000);
// Orçamento total da cadeia de modelos. O Gemini responde 503 "high demand" em
// ~1,5s quando está saturado: sem um teto total, cada nova rodada de tentativas
// passava do limite da Function. Com o teto, tentamos de novo enquanto couber.
const DEADLINE_MS = Number(process.env.AI_DEADLINE_MS || 21000);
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

async function callGemini({ base, key, model, system, user, json, temperature, ms, noThinking }) {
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
          // Alguns modelos (3.5-flash-lite) rejeitam esse campo com 400 — nesse
          // caso a tentativa é repetida sem ele (noThinking).
          ...(noThinking ? {} : { thinkingConfig: { thinkingBudget: 0 } })
        }
      })
    }, ms || TIMEOUT_MS);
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

async function callOpenAiCompatible({ base, key, model, system, user, temperature, ms }) {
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
    }, ms || TIMEOUT_MS);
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
    payload = JSON.parse(raw || '{}');
  } catch (e) {
    return reply(400, { error: 'JSON inválido.' });
  }

  // Doutrina narrativa por modo: o app manda a tarefa (contrato de JSON) e o
  // servidor manda a direção de história. Juntas, sem estourar o contexto.
  const mode = String(payload.mode || '').toLowerCase();
  const doctrine = STORY_ENGINE_ON ? (DOCTRINES[mode] || '') : '';
  const system = [doctrine, String(payload.system || '').slice(0, 6000)]
    .filter(Boolean).join('\n\n---\n\n').slice(0, 18000);
  const user = String(payload.user || '').slice(0, 14000);
  const json = !!payload.json;
  const temperature = typeof payload.temperature === 'number' ? Math.min(Math.max(payload.temperature, 0), 1.2) : 0.85;

  if (!user.trim()) return reply(400, { error: 'Pedido vazio.' });

  const provider = String(process.env.AI_PROVIDER || 'gemini').toLowerCase();
  const meta = PROVIDERS[provider];
  if (!meta) {
    return reply(500, { error: 'AI_PROVIDER inválido: "' + provider + '". Use gemini, openai, openrouter, zai, router9 ou compatible.' });
  }

  const isRouter9 = provider === 'router9';

  const key = isRouter9 ? '' : (process.env.AI_API_KEY
    || process.env.GEMINI_API_KEY
    || process.env.OPENAI_API_KEY
    || process.env.OPENROUTER_API_KEY
    || '');
  if (!isRouter9 && !key) {
    return reply(503, { error: 'IA do servidor ainda não configurada. Defina GEMINI_API_KEY (ou AI_API_KEY) nas variáveis de ambiente do Netlify e faça um novo deploy.' });
  }

  const base = process.env.AI_BASE_URL || meta.base;
  const model = process.env.AI_MODEL || meta.model;
  if (!base || !model) {
    return reply(500, { error: 'Configure AI_BASE_URL e AI_MODEL para este provedor.' });
  }

  // Cadeia de modelos: se o principal estourar o tempo ou voltar 5xx/429,
  // tenta o fallback leve antes de devolver erro ao visitante.
  const models = [model];
  // AI_MODEL_FALLBACK aceita uma lista separada por vírgula.
  String(process.env.AI_MODEL_FALLBACK || (provider === 'gemini' ? 'gemini-3.1-flash-lite' : ''))
    .split(',').map(m => m.trim()).filter(m => m && m !== model)
    .forEach(m => models.push(m));

  function retriable(status) {
    return status === 0 || status === 408 || status === 429 || status >= 500;
  }

  try {
    let result = null;
    const deadline = Date.now() + DEADLINE_MS;

    async function attempt(model, capMs, noThinking) {
      if (provider === 'gemini') {
        return callGemini({ base, key, model, system, user, json, temperature, ms: capMs, noThinking });
      }
      if (isRouter9) {
        // 9router local via Netlify Function proxy (sem chave, OpenAI-compatível)
        return callOpenAiCompatible({ base, key: '', model, system, user, temperature, ms: capMs });
      }
      return callOpenAiCompatible({ base, key, model, system, user, temperature, ms: capMs });
    }

    // Até 2 rodadas sobre a cadeia de modelos, sempre respeitando o teto total:
    // 503/"high demand" volta rápido, então repetir cabe no orçamento.
    outer: for (let round = 0; round < 2; round++) {
      for (let i = 0; i < models.length; i++) {
        const remaining = deadline - Date.now();
        if (remaining < 1200) break outer;
        const cap = Math.min(i === 0 ? TIMEOUT_MS : TIMEOUT_FALLBACK_MS, remaining);
        result = await attempt(models[i], cap, false);

        // Modelo que recusa o campo thinkingConfig: repete sem ele.
        if (result.error !== undefined && result.status === 400 && /thinking/i.test(String(result.error))) {
          const left = deadline - Date.now();
          if (left > 1200) result = await attempt(models[i], Math.min(cap, left), true);
        }

        if (result.error === undefined) break outer;
        if (!retriable(result.status)) break outer;
      }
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
    return reply(200, doctrine ? { text, engine: DOCTRINE_ID, mode } : { text });
  } catch (err) {
    return reply(502, { error: 'Falha ao falar com o provedor: ' + (err && err.message ? err.message : String(err)) });
  }
};
